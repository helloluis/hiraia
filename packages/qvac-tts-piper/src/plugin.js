// Worker-side QVAC plugin entry (Bare only): Piper-family VITS voices on `@qvac/onnx`,
// QVAC's own ONNX Runtime addon. List "qvac-tts-piper/plugin" in qvac.config.json.
//
// The plugin registers the `tts-piper` model type and implements the SDK's standard
// `textToSpeech` operation, so applications call loadModel() and textToSpeech() exactly as
// they do for the built-in speech engines.
import { z } from 'zod'
import fs from 'bare-fs'
import crypto from 'bare-crypto'
import { definePlugin, defineHandler } from '@qvac/sdk/plugin-utils'
import { createPiperPlugin } from './plugin-factory.js'
import { qvacOnnxBackend } from './backend-qvac-onnx.js'

export const piperPlugin = createPiperPlugin({ backend: qvacOnnxBackend, fs, crypto, z, definePlugin, defineHandler })
export default piperPlugin
