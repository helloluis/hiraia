import annotations from './reviewed-card-pronunciations.json';
/** Original source field is retained across the UI's trim step. Never infer a sense. */
export type CardVoiceContext = {cardId:string;field:'body'|'title';originalText:string};
export function reviewedCardHints(text:string,language:string,model:string,context?:CardVoiceContext) {
 const a=(annotations.cards as Record<string,typeof annotations.cards['ffct-27862']>)[context?.cardId??''];
 if(language!=='tagalog'||model!=='filipino'||!context||context.field!=='body'||!a||a.field!=='body'
   ||context.originalText!==a.exactText||text!==a.exactText||text!==text.normalize('NFC'))return [];
 const lex=annotations.lexicon[a.sense as keyof typeof annotations.lexicon];
 if(!lex||[...text].slice(a.start,a.end).join('')!==lex.word)return [];
 return [{start:a.start,end:a.end,phonemes:lex.phonemes,source:'reviewed-card:'+context.cardId+':'+a.sense,
  status:'HUMAN_ACCEPTED_EXACT_HOST_CLIP',acceptedWavSha256:lex.acceptedWavSha256}];
}
