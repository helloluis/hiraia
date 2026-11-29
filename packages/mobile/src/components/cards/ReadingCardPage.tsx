import {useEffect, useState} from 'react';
import {Image, Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import type {Language} from '@hiraia/shared';
import {type CardChoice, type CardFact, bandLabel} from '../../data/cards';
import {useCardCopy, useChoiceLabels} from '../../data/cardTextSource';
import {useLatchedArtSource} from '../../data/artSource';
import {card, fonts} from '../../theme';
import {uiStrings} from '../../config/strings';
import {CardSpeaker} from './CardSpeaker';
import {Lightbox} from '../Lightbox';
import {chooseReadingSize, readingBodySpace, readingSizes, type ReadingMeasures} from './readingSpace';
import {emphasisRuns, readingLayout} from './readingLayout';

/** Regular phone cards only. Same corpus, image resolver, speaker and choices as the feed. */
export function ReadingCardPage({fact,choices,language,onChoose,pagesRead,ticksOn,minimumHeight=0}: {
 fact:CardFact;choices:CardChoice[];language:Language;onChoose:(choice:CardChoice)=>void;
 pagesRead:number;ticksOn:number;minimumHeight?:number;
}) {
 const {width,fontScale}=useWindowDimensions();const layout=readingLayout(width);
 // Native Image adds the asset's intrinsic dimensions. Override both so the
 // original illustration fits its frame without cropping or extra blank height.
 const imageWidth=layout.artWidth-18;
 const {text,originalText,emphasis,title}=useCardCopy(fact, language);
 const labels=useChoiceLabels(choices,language);
 const art=useLatchedArtSource(fact.slug,fact.id);
 const [zoom,setZoom]=useState(false);const [ratio,setRatio]=useState(1);
 useEffect(()=>{
  let active=true;
  if(art!=null){const asset=Image.resolveAssetSource(art);if(asset?.width&&asset.height)setRatio(asset.width/asset.height);
   else if(asset?.uri)Image.getSize(asset.uri,(w,h)=>{if(active&&h)setRatio(w/h)},()=>{});
  }
  return()=>{active=false};
 },[art]);
 const label=title || bandLabel(title,fact.topic,Number.MAX_SAFE_INTEGER);
 const t=uiStrings(language);
 const [headingHeight,setHeadingHeight]=useState(0);
 const [choicesHeight,setChoicesHeight]=useState(0);
 const bodySpace=readingBodySpace(minimumHeight,layout.cardPadding,headingHeight,choicesHeight);
 return <View testID="reading-card" style={[s.card,{padding:layout.cardPadding,minHeight:Math.max(0,minimumHeight-3)}]}>
  <View testID="reading-card-heading" style={s.head} onLayout={e=>setHeadingHeight(e.nativeEvent.layout.height)}>
   <Text accessibilityRole="header" style={s.title}>{label}</Text>
   <View style={s.speaker}><CardSpeaker cardId={fact.id} originalText={originalText} text={text} language={language} variant="reading" /></View>
  </View>
  <View testID="reading-content" style={s.content}>
  {art!=null && <>
   <Pressable testID="reading-art" accessibilityRole="imagebutton" accessibilityLabel={label}
    onPress={()=>setZoom(true)} style={({pressed,focused}:any)=>[s.plate,{width:layout.artWidth},(pressed||focused)&&s.focus]}>
    <Image source={art} resizeMode="contain" style={{width:imageWidth,height:imageWidth/ratio,backgroundColor:card.plate}} />
   </Pressable>
   <Lightbox visible={zoom} desc={label} source={art} onClose={()=>setZoom(false)} />
  </>}
  <MeasuredBody key={JSON.stringify([text,emphasis,width,fontScale])} cardId={fact.id} text={text} emphasis={emphasis} available={bodySpace} illustrated={art!=null} />
  </View>
  <View testID="reading-choices" onLayout={e=>setChoicesHeight(e.nativeEvent.layout.height)}>
  {choices.map((choice,i)=><Pressable key={i} accessibilityRole="button"
   accessibilityLabel={`${labels[i] ?? choice.label}; ${t.cards.nextCard}. ${pagesRead}`}
   onPress={()=>onChoose(choice)} style={({pressed,focused}:any)=>[s.next,(pressed||focused)&&s.focus]}>
   <Text style={s.nextTitle}>{labels[i] ?? choice.label}</Text>
   <View testID="next-progress" style={s.progress} accessible={false}>
    <View style={s.ticks}>{Array.from({length:5},(_,j)=><View key={j} style={[s.tick,{opacity:j<ticksOn?1:.35}]}/>)}</View>
    <Text style={s.count}>{pagesRead}</Text>
    <View style={s.arrow}><Svg width={23} height={23} viewBox="0 0 24 24"><Path d="m5 9 7 7 7-7" fill="none" stroke={card.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/></Svg></View>
   </View>
  </Pressable>)}
  </View>
 </View>;
}
/** Hidden native probes share the visible width, fonts, emphasis and system scaling.
 * They never participate in layout, focus, touch or accessibility traversal.
 */
function MeasuredBody({cardId,text,emphasis,available,illustrated}: {
 cardId:string;text:string;emphasis?:string|string[]|null;available:number;illustrated:boolean;
}) {
 const [measured,setMeasured]=useState<ReadingMeasures>({});
 const size=chooseReadingSize(measured,available,illustrated);
 useEffect(()=>{
  if(process.env.EXPO_PUBLIC_HIRAIA_LAYOUT_EVIDENCE==='1') console.info('HIRAIA_READING_LAYOUT',JSON.stringify({cardId,size,lineHeight:size*1.4,available,illustrated,measured}));
 },[cardId,size,available,illustrated,measured]);
 const runs=()=>emphasisRuns(text,emphasis).map((run,i)=><Text key={i} style={run.emphasis?s.em:undefined}>{run.text}</Text>);
 return <View>
  <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.probes}>
   {!illustrated && readingSizes.map(candidate=><Text key={candidate} style={[s.body,{fontSize:candidate,lineHeight:candidate*1.4,marginBottom:0}]}
    onLayout={event=>{const height=event.nativeEvent.layout.height;
     setMeasured(previous=>previous[candidate]?.height===height?previous:{...previous,[candidate]:{height,lines:previous[candidate]?.lines??0}});
    }} onTextLayout={event=>{const lines=event.nativeEvent.lines.length;
     setMeasured(previous=>previous[candidate]?.lines===lines?previous:{...previous,[candidate]:{height:previous[candidate]?.height??Infinity,lines}});
    }}>{runs()}</Text>)}
  </View>
  <Text testID="reading-body" style={[s.body,{fontSize:size,lineHeight:size*1.4}]}>{runs()}</Text>
 </View>;
}
const s=StyleSheet.create({
 content:{flexGrow:1,justifyContent:'center'},
 probes:{position:'absolute',left:0,right:0,top:0,opacity:0},
 card:{backgroundColor:card.stock,borderRadius:17,borderWidth:1,borderColor:card.sage,marginHorizontal:12,marginBottom:3,borderBottomWidth:3},
 head:{flexDirection:'row',alignItems:'center',gap:8,marginBottom:12,paddingBottom:10,borderBottomWidth:1,borderBottomColor:card.sage},
 title:{flex:1,minWidth:0,fontFamily:fonts.slab,fontSize:21,lineHeight:25,letterSpacing:-.25,color:card.ink},
 speaker:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
 plate:{maxWidth:'100%',alignSelf:'center',marginBottom:12,padding:7,borderWidth:2,borderColor:card.ink,borderRadius:8,backgroundColor:card.peach,overflow:'hidden'},
 body:{fontFamily:fonts.cardBody,color:card.ink,fontSize:20,lineHeight:28,marginBottom:15},
 em:{backgroundColor:card.peach,fontFamily:fonts.cardBodyBold},
 next:{flexDirection:'row',alignItems:'center',gap:8,minHeight:60,paddingLeft:12,paddingRight:8,paddingVertical:8,borderRadius:11,backgroundColor:card.gold,marginBottom:3,borderBottomWidth:3,borderBottomColor:card.ink},
 nextTitle:{flex:1,minWidth:0,fontFamily:fonts.slab,fontSize:19,lineHeight:24,color:card.ink},
 progress:{flexDirection:'row',alignItems:'center',minHeight:44,gap:6},
 ticks:{flexDirection:'row',gap:3},tick:{width:4,height:9,borderRadius:1,backgroundColor:card.ink},
 count:{fontFamily:fonts.cardBodyBold,fontSize:14,lineHeight:18,color:card.ink},
 arrow:{width:44,height:44,alignItems:'center',justifyContent:'center'},
 focus:{outlineWidth:2,outlineColor:card.gold,opacity:.85},
});
