"""Reproduce the weight-free execution plans for the two pinned Piper exports.

Run with Python + onnx, an expanded v05 asset directory, and an output directory.
Unmodified TensorProto data stays at its original byte offset in model.onnx.
"""
import argparse, gzip, hashlib, json, math
from pathlib import Path
import onnx
from onnx import TensorProto, helper

def fields(buf, start, end):
    def varint(i):
        value = shift = 0
        while i < end and shift < 64:
            byte = buf[i]; i += 1
            value |= (byte & 127) << shift
            if byte < 128: return value, i
            shift += 7
        raise ValueError('Invalid protobuf varint')
    pos = start
    while pos < end:
        tag, pos = varint(pos)
        kind = tag & 7
        if kind == 2:
            count, pos = varint(pos)
            assert pos + count <= end
            yield tag >> 3, pos, pos + count
            pos += count
        elif kind == 0: _, pos = varint(pos)
        elif kind == 1: pos += 8
        elif kind == 5: pos += 4
        else: raise ValueError('Unsupported wire type')
    assert pos == end

def raw_offsets(buf):
    [(g, end)] = [(a,b) for n,a,b in fields(buf,0,len(buf)) if n == 7]
    tensors = {}
    for n,a,b in fields(buf,g,end):
        if n != 5: continue
        desc = {k:(i,j) for k,i,j in fields(buf,a,b) if k in (8,9)}
        assert 8 in desc and 9 in desc
        i,j = desc[8]
        tensors[buf[i:j].decode()] = desc[9]
    return tensors

def halo(nodes, latent, hop):
    """Exact maximum latent-frame distance for any output phase of this decoder."""
    by_output = {out:n for n in nodes for out in n.output}
    def walk(name, low, high):
        if name == latent: return [(low,high)]
        if name not in by_output: return []
        n = by_output[name]
        if n.op_type in ('Conv','ConvTranspose'):
            cfg = {a.name:list(a.ints) for a in n.attribute}
            k, stride, dilation, pad = cfg['kernel_shape'][0], cfg['strides'][0], cfg['dilations'][0], cfg['pads'][0]
            if n.op_type == 'Conv':
                low,high = low*stride-pad, high*stride-pad+dilation*(k-1)
            else:
                low,high = math.ceil((low+pad-dilation*(k-1))/stride), (high+pad)//stride
            return walk(n.input[0], low, high)
        if n.op_type == 'Constant': return []
        assert n.op_type in ('LeakyRelu','Add','Div','Tanh','Identity','Mul'), n.op_type
        return [interval for arg in n.input for interval in walk(arg,low,high)]
    ranges = walk(nodes[-1].output[0],0,hop-1)
    return max(-min(a for a,b in ranges),max(b for a,b in ranges))

def generate(assets, target, label, expected):
    buf = (assets/'models'/label/'model.onnx').read_bytes()
    assert hashlib.sha256(buf).hexdigest() == expected
    offsets = raw_offsets(buf)
    m = onnx.load_from_string(buf)
    nodes = list(m.graph.node)
    start = next(i for i,n in enumerate(nodes) if n.name.startswith('/flow/'))
    decoder_start = next(i for i,n in enumerate(nodes) if n.name == '/dec/conv_pre/Conv')
    enc, flow, decoder = nodes[:start], nodes[start:decoder_start], nodes[decoder_start:]
    downstream = flow + decoder
    boundary = {v for n in enc for v in n.output} & {v for n in downstream for v in n.input}
    parents = {v:n.op_type for n in enc for v in n.output}
    names = {v:{'Add':'piper_frames','Cast':'piper_mask'}[parents[v]] for v in boundary}
    assert set(names.values()) == {'piper_frames','piper_mask'} and len(names) == 2
    # Flow operations other than these convolutions are pointwise in time. The
    # two pinned exports slice, split and concatenate channels. Summing all
    # convolution radii also bounds paths containing residual connections.
    vocoder_radius = halo(decoder, decoder[0].input[0], 256)
    assert vocoder_radius <= 16
    radius = vocoder_radius
    assert {n.op_type for n in flow} <= {'Add','Concat','Constant','ConstantOfShape','Conv','Exp','Mul',
                                          'Neg','Shape','Sigmoid','Slice','Split','Sub','Tanh'}
    for n in flow:
        if n.op_type == 'Conv':
            attrs = {a.name:list(a.ints) for a in n.attribute}
            assert attrs['strides'] == [1] and attrs['pads'][0] == attrs['pads'][1]
            assert 2 * attrs['pads'][0] == (attrs['kernel_shape'][0]-1)*attrs['dilations'][0]
            radius += attrs['pads'][0]
    assert radius <= 64
    for n in nodes:
        for args in (n.input,n.output):
            for i,value in enumerate(args):
                if value in names: args[i] = names[value]
    middle = [helper.make_tensor_value_info(name,TensorProto.FLOAT,[1,channels,'frames'])
              for name,channels in [('piper_frames',192),('piper_mask',1)]]
    # The inverse flow needs a larger input neighbourhood than the high-rate
    # vocoder. Crop between the two original stages after the flow has run.
    # Omitting both bounds evaluates the complete original decoder as before.
    bounds = ['piper_vocoder_start', 'piper_vocoder_end']
    bounds_info = [helper.make_tensor_value_info(name, TensorProto.INT64, [1]) for name in bounds]
    indices = [helper.make_tensor(name, TensorProto.INT64, [1], [value]) for name, value in
               zip([*bounds, 'piper_time_axis'], [0, 2**63 - 1, 2])]
    original_latent = decoder[0].input[0]
    sliced = 'piper_vocoder_window'
    crop = helper.make_node('Slice', [original_latent, *bounds, 'piper_time_axis'], [sliced], name='piper_vocoder_context')
    decoder[0].input[0] = sliced
    info = {'sourceSha256':expected,'requiredContextFrames':radius,'requiredVocoderContextFrames':vocoder_radius,'plans':{}}
    for side,ops,inputs,outputs in [('encoder',enc,list(m.graph.input),middle),
                                    ('decoder',flow+[crop]+decoder,middle+bounds_info,list(m.graph.output))]:
        needs = {item for n in ops for item in n.input}
        external = []
        for t in m.graph.initializer:
            if t.name not in needs: continue
            a,b = offsets[t.name]
            assert buf[a:b] == t.raw_data
            tensor=TensorProto();tensor.CopyFrom(t);tensor.ClearField('raw_data')
            tensor.data_location=TensorProto.EXTERNAL
            for k,v in [('location','model.onnx'),('offset',str(a)),('length',str(b-a))]:
                entry=tensor.external_data.add();entry.key=k;entry.value=v
            external.append(tensor)
        graph = helper.make_graph(ops,side,inputs,outputs,external + (indices if side == 'decoder' else []))
        plan = helper.make_model(graph,opset_imports=m.opset_import,ir_version=m.ir_version)
        binary=plan.SerializeToString()
        name=label+'-'+side+'.plan.gz'
        (target/name).write_bytes(gzip.compress(binary,mtime=0))
        info['plans'][side]=hashlib.sha256(binary).hexdigest()
    return info

if __name__ == '__main__':
    ap=argparse.ArgumentParser();ap.add_argument('assets',type=Path);ap.add_argument('out',type=Path);args=ap.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    pins=json.loads((Path(__file__).resolve().parents[2]/'src/voice/v05/bundled-integrity.json').read_text())
    records={v:generate(args.assets,args.out,v,pins['models/'+v+'/model.onnx']) for v in ['english-rc','filipino']}
    (args.out/'plans.json').write_text(json.dumps(records,indent=2)+'\n')
