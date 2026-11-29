/** Lean RC: all four models are explicitly provisioned, never Metro assets. */
export const isBundledVoice = (_id:string):boolean => false;
export function bundledVoiceModule(_id:string):number {throw Error('Download the voice in Settings first');}
