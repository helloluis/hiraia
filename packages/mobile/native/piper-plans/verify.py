"""Check the shipped plans against their exact original models and the native decoder's tile schedule."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort


def verify(model_directory, model_id, ids, recipe):
    for name, digest in recipe['plans'].items():
        path = model_directory / f'piper-v2-{name}.plan'
        assert hashlib.file_digest(path.open('rb'), 'sha256').hexdigest() == digest
    original = model_directory / 'model.onnx'
    assert hashlib.file_digest(original.open('rb'), 'sha256').hexdigest() == recipe['sourceSha256']
    assert 0 < recipe['requiredContextFrames'] <= 64
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1

    def session(path):
        return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])

    full = session(original)
    encoder = session(model_directory / 'piper-v2-encoder.plan')
    decoder = session(model_directory / 'piper-v2-decoder.plan')
    results = []
    for scales in ([0, 1, 0], [0.667, 1, 0.8]):
        inputs = {
            'input': np.array([ids], dtype=np.int64),
            'input_lengths': np.array([len(ids)], dtype=np.int64),
            'scales': np.array(scales, dtype=np.float32),
        }
        latent, mask = encoder.run(None, inputs)
        wave, = decoder.run(None, {'piper_frames': latent, 'piper_mask': mask})
        pieces = []
        start, step = 0, 48
        frames = latent.shape[-1]
        while start < frames:
            end = min(start + step, frames)
            left, right = max(0, start - 64), min(end + 64, frames)
            tile, = decoder.run(None, {'piper_frames': np.ascontiguousarray(latent[..., left:right]),
                                       'piper_mask': np.ascontiguousarray(mask[..., left:right])})
            pieces.append(tile[..., (start-left)*256:(end-left)*256])
            start, step = end, min(192, step * 2)
        tiled = np.concatenate(pieces, axis=-1)
        assert wave.shape == tiled.shape == (1, 1, frames * 256)
        error = float(np.max(np.abs(tiled - wave)))
        assert np.isfinite(tiled).all() and error < 1 / 32768, (model_id, error)
        result = dict(model=model_id, tokens=len(ids), samples=tiled.size, scales=scales, sameLatentMaxError=error)
        if scales[0] == 0:
            # A second invocation at production scales legitimately draws different noise.
            reference, = full.run(None, inputs)
            assert reference.shape == tiled.shape
            difference = float(np.max(np.abs(reference - tiled)))
            assert difference < 1 / 32768, (model_id, difference)
            result['originalMaxErrorAtZeroNoise'] = difference
        results.append(result)
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path, help='staged APK v05 directory')
    parser.add_argument('cases', type=Path, help='JSON containing parts with voice and accepted ids')
    parser.add_argument('report', type=Path)
    args = parser.parse_args()
    models = json.loads(Path(__file__).with_name('plans.json').read_text())
    cases = json.loads(args.cases.read_text())['parts']
    rows = []
    for model, recipe in models.items():
        case = max((c for c in cases if c['voice'] == model), key=lambda c: len(c['ids']))
        rows += verify(args.assets / 'models' / model, model, case['ids'], recipe)
    args.report.write_text(json.dumps(rows, indent=2) + '\n')
    print(json.dumps(rows))
