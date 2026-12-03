// Worker-side QVAC plugin entry (Bare only): the same `tts-piper` model type and standard
// `textToSpeech` operation, running on the qvac-tts-piper-native addon. Inference happens on
// libuv worker threads, so the QVAC worker stays responsive, and a run can be interrupted.
// List "qvac-tts-piper/native/plugin" in qvac.config.json (instead of "qvac-tts-piper/plugin").
import { z } from 'zod'
import fs from 'bare-fs'
import crypto from 'bare-crypto'
import { definePlugin, defineHandler } from '@qvac/sdk/plugin-utils'
import { createPiperPlugin } from './plugin-factory.js'
import { nativeBackend } from './backend-native.js'

export const piperNativePlugin = createPiperPlugin({ backend: nativeBackend, fs, crypto, z, definePlugin, defineHandler })
export default piperNativePlugin
