#!/usr/bin/env python3
"""Measure lossless PDF candidates on COPIES. Never edits a source/library file.

Requires an isolated analysis environment with pikepdf 10.18.3/Pillow and Poppler.
No runtime dependency, model call, rasterization or pixel downsampling. Results
are candidates for content-owner review, not newly published curriculum assets.
"""
import argparse
import collections
import hashlib
import gzip
import io
import json
import pathlib
import resource
import struct
import subprocess
import tempfile
import time
import zlib


def sha(data):
    return hashlib.sha256(data).hexdigest()


def semantic(pdf):
    """Decoded streams, page order/text and links are checked independently."""
    import pikepdf
    streams = collections.Counter()
    images = collections.Counter()
    for obj in pdf.objects:
        if not isinstance(obj, pikepdf.Stream) or str(obj.get('/Type', '')) in ['/ObjStm', '/XRef']:
            continue
        try:
            data = obj.read_bytes()
            mode = 'decoded'
        except pikepdf.PdfError:
            data = obj.read_raw_bytes()
            mode = str(obj.get('/Filter', 'raw'))
        identity = (str(obj.get('/Type', '')), str(obj.get('/Subtype', '')), mode, len(data), sha(data))
        streams[identity] += 1
        if str(obj.get('/Subtype', '')) == '/Image':
            images[identity + (int(obj.Width), int(obj.Height), int(obj.get('/BitsPerComponent', 0)))] += 1
    links = [[str(a.get('/A', {}).get('/URI', '')) for a in page.get('/Annots', [])] for page in pdf.pages]
    boxes = [[str(page.get(k, '')) for k in ['/MediaBox', '/CropBox', '/Rotate']] for page in pdf.pages]
    return {'streams': sorted((list(k), n) for k, n in streams.items()),
            'images': sorted((list(k), n) for k, n in images.items()), 'links': links, 'boxes': boxes,
            'pages': len(pdf.pages), 'metadata': {str(k): str(v) for k, v in pdf.docinfo.items()}}


def predictor_stream(obj):
    """Use PNG row prediction without altering even one decoded image sample."""
    import pikepdf
    from PIL import Image
    if str(obj.get('/Filter', '')) != '/FlateDecode' or obj.get('/BitsPerComponent', 0) != 8:
        return None
    color = obj.get('/ColorSpace')
    if str(color) == '/DeviceRGB':
        colors = 3
    elif str(color) == '/DeviceGray':
        colors = 1
    elif isinstance(color, pikepdf.Array) and len(color) == 2 and str(color[0]) == '/ICCBased':
        colors = int(color[1].get('/N', 0))
    else:
        return None
    if colors not in [1, 3]:
        return None
    width, height = int(obj.Width), int(obj.Height)
    raw = obj.read_bytes()
    if width * height * colors != len(raw) or len(raw) > 32 * 1024 * 1024:
        return None
    png = io.BytesIO()
    Image.frombytes('RGB' if colors == 3 else 'L', (width, height), raw).save(png, format='PNG', optimize=True, compress_level=9)
    data, offset, parts = png.getvalue(), 8, []
    while offset < len(data):
        size = struct.unpack('>I', data[offset:offset + 4])[0]
        kind, body = data[offset + 4:offset + 8], data[offset + 8:offset + 8 + size]
        crc = struct.unpack('>I', data[offset + 8 + size:offset + 12 + size])[0]
        if zlib.crc32(kind + body) & 0xffffffff != crc:
            raise ValueError('PNG checksum mismatch')
        if kind == b'IDAT':
            parts.append(body)
        offset += size + 12
    encoded = b''.join(parts)
    if len(encoded) >= len(obj.read_raw_bytes()):
        return None
    obj.write(encoded, filter=pikepdf.Name.FlateDecode,
              decode_parms=pikepdf.Dictionary(Predictor=15, Colors=colors, BitsPerComponent=8, Columns=width))
    if obj.read_bytes() != raw:
        raise ValueError('Predictor changed pixels')
    return len(raw)


def worker(source, output, method):
    import pikepdf
    pikepdf.settings.set_flate_compression_level(9)
    start = time.monotonic()
    optimized = 0
    with pikepdf.Pdf.open(source) as pdf:
        before = semantic(pdf)
        if method == 'png-predictor':
            for obj in pdf.objects:
                if isinstance(obj, pikepdf.Stream) and str(obj.get('/Subtype', '')) == '/Image' and predictor_stream(obj):
                    optimized += 1
        pdf.save(output, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate,
                 recompress_flate=method == 'flate', normalize_content=False)
    save_seconds = time.monotonic() - start
    decode_start = time.monotonic()
    with pikepdf.Pdf.open(output) as pdf:
        after = semantic(pdf)
        warnings = pdf.check_pdf_syntax()
    decode_seconds = time.monotonic() - decode_start
    if before != after:
        raise ValueError('Decoded streams, images, page boxes, links or metadata changed')
    if warnings:
        raise ValueError('PDF syntax warnings')
    return {'method': method, 'flateLevel': 9, 'sourceBytes': source.stat().st_size, 'candidateBytes': output.stat().st_size,
            'sourceSha256': sha(source.read_bytes()), 'candidateSha256': sha(output.read_bytes()),
            'imageStreamsOptimized': optimized, 'decodedImageStreams': sum(n for _, n in before['images']),
            'pages': before['pages'], 'saveSeconds': save_seconds, 'decodeSeconds': decode_seconds,
            'peakRssKiB': resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            'decodedStreamsImagesLinksMetadataEqual': True, 'syntaxWarnings': 0}


def quality(source, output, pages):
    from PIL import Image
    texts = [subprocess.check_output(['pdftotext', '-layout', str(p), '-'], timeout=60) for p in [source, output]]
    if texts[0] != texts[1]:
        raise ValueError('Extracted Unicode text changed')
    checked = []
    with tempfile.TemporaryDirectory(prefix='tala-pdf-render-') as temp:
        for dpi, selected in [(96, range(1, pages + 1)), (200, sorted({1, max(1, pages // 2), pages}))]:
            for page in selected:
                pixels = []
                for index, file in enumerate([source, output]):
                    prefix = pathlib.Path(temp) / str(index)
                    subprocess.run(['pdftoppm', '-f', str(page), '-l', str(page), '-r', str(dpi), '-singlefile', '-png', str(file), str(prefix)],
                                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=90)
                    with Image.open(prefix.with_suffix('.png')) as image:
                        pixels.append((image.size, image.mode, sha(image.tobytes())))
                if pixels[0] != pixels[1]:
                    raise ValueError(f'Render changed: page {page} at {dpi} dpi')
                checked.append({'page': page, 'dpi': dpi, 'pixelSha256': pixels[0][2]})
    return {'textEqual': True, 'textSha256': sha(texts[0]), 'renders': checked, 'allRenderedPixelsEqual': True,
            'reader': 'Poppler pdftoppm on Linux; native Acrobat/Preview/Android reader still unverified'}


def main():
    import sys
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=pathlib.Path)
    parser.add_argument('output', type=pathlib.Path)
    parser.add_argument('--method', choices=['flate', 'png-predictor'], default='png-predictor')
    parser.add_argument('--worker', action='store_true')
    args = parser.parse_args()
    source, output = args.source.resolve(), args.output.resolve()
    if source == output or output.exists():
        raise ValueError('Source is immutable and output must be a new file')
    if args.worker:
        print(json.dumps(worker(source, output, args.method)))
        return
    # Separate process makes compression/decompression peak RSS a per-file measurement.
    result = subprocess.run([sys.executable, __file__, str(source), str(output), '--method', args.method, '--worker'],
                            capture_output=True, text=True, check=True, timeout=180)
    report = json.loads(result.stdout)
    report['quality'] = quality(source, output, report['pages'])
    report['transferGzip9Bytes'] = len(gzip.compress(output.read_bytes(), compresslevel=9, mtime=0))
    import pikepdf
    report['tools'] = {'pikepdf': pikepdf.__version__, 'qpdf': pikepdf.__libqpdf_version__}
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
