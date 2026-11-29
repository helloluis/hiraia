/** V5 phone layout. Dimensions are logical pixels; text never shrinks to fit a card. */
export function readingLayout(width: number) {
 const cardPadding = width <= 375 ? 8 : 12;
 return {toolbarHeight:44,logoWidth:70,logoHeight:44,bodySize:20,bodyLineHeight:28,
   cardPadding,artWidth:Math.min(320,width-24-2*cardPadding-2)};
}
/** Presentation only: preserve every character, including paragraph breaks. */
export function emphasisRuns(text: string, emphasis?: string | string[] | null) {
 const terms=(Array.isArray(emphasis)?emphasis:[emphasis]).filter((s):s is string=>!!s);
 const ranges=terms.map(term=>({start:text.indexOf(term),end:text.indexOf(term)+term.length})).filter(x=>x.start>=0).sort((a,b)=>a.start-b.start);
 const runs:{text:string;emphasis:boolean}[]=[];let cursor=0;
 for(const x of ranges){if(x.start<cursor)continue;if(x.start>cursor)runs.push({text:text.slice(cursor,x.start),emphasis:false});runs.push({text:text.slice(x.start,x.end),emphasis:true});cursor=x.end}
 if(cursor<text.length || !runs.length)runs.push({text:text.slice(cursor),emphasis:false});
 return runs;
}
