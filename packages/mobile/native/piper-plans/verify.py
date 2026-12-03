"""Check the shipped plans against their exact original models and the native decoder's tile schedule."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort


def verify(model_directory, model_id, ids, recipe):
    for name, digest in recipe['plans'].items():
        path = model_directory / f'piper-v3-{name}.plan'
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
    encoder = session(model_directory / 'piper-v3-encoder.plan')
    decoder = session(model_directory / 'piper-v3-decoder.plan')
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
            vocoder_left, vocoder_right = max(0, start - 16), min(frames, end + 16)
            if vocoder_right - vocoder_left < 80:
                vocoder_right = min(right, vocoder_left + 80)
                vocoder_left = max(left, vocoder_right - 80)
            tile, = decoder.run(None, {'piper_frames': np.ascontiguousarray(latent[..., left:right]),
                                       'piper_mask': np.ascontiguousarray(mask[..., left:right]),
                                       'piper_vocoder_start': np.array([vocoder_left-left], dtype=np.int64),
                                       'piper_vocoder_end': np.array([vocoder_right-left], dtype=np.int64)})
            pieces.append(tile[..., (start-vocoder_left)*256:(end-vocoder_left)*256])
            start, step = end, min(288, step * 2)
        tiled = np.concatenate(pieces, axis=-1)
        assert wave.shape == tiled.shape == (1, 1, frames * 256)
        error = float(np.max(np.abs(tiled - wave)))
        assert np.isfinite(tiled).all() and error < 1 / 32768, (model_id, error)
        result = dict(model=model_id, tokens=len(ids), samples=tiled.size, scales=scales, sameLatentMaxError=error)
        pcm = lambda v: (np.clip(v, -1, 1) * np.where(v < 0, 32768., 32767.)).astype(np.int16)
        result['changedPcmSamples'] = int(np.count_nonzero(pcm(tiled) != pcm(wave)))
        assert result['changedPcmSamples'] == 0, (model_id, result)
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
