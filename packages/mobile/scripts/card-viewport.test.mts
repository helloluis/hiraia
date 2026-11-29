import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chooseReadingSize, readingBodySpace, type ReadingMeasures} from '../src/components/cards/readingSpace';

// Heights represent native layout results, including system font scaling and wrapping.
const mantis:ReadingMeasures={20:{height:168,lines:6},22:{height:216,lines:7},24:{height:269,lines:8}};
test('measured Mantis copy uses more room without exceeding the 24/33.6 ceiling',()=>{
 assert.equal(chooseReadingSize(mantis,400,false),24);
 assert.equal(chooseReadingSize(mantis,250,false),22);
 assert.equal(chooseReadingSize(mantis,180,false),20);
});
test('long copy and increased text size overflow naturally at 20/28; never shrink',()=>{
 const long={20:{height:560,lines:20},22:{height:677,lines:22},24:{height:806,lines:24}};
 for(const available of [0,200,559]) assert.equal(chooseReadingSize(long,available,false),20);
 assert.equal(chooseReadingSize(long,700,false),22);
});
test('short sentences have a modest ceiling even in a very tall viewport',()=>{
 assert.equal(chooseReadingSize({20:{height:56,lines:2},22:{height:61.6,lines:2},24:{height:67.2,lines:2}},1200,false),22);
});
test('illustrated cards keep the established reading size regardless of free space',()=>{
 assert.equal(chooseReadingSize(mantis,1200,true),20);
});
test('missing or stale native measurements never guess a larger font',()=>{
 for(const m of [{},{24:{height:100,lines:3}},{20:{height:0,lines:0}}]) assert.equal(chooseReadingSize(m,500,false),20);
 assert.equal(chooseReadingSize(mantis,NaN,false),20);
 assert.equal(chooseReadingSize({20:mantis[20],24:{height:Infinity,lines:7}},500,false),20);
});
test('remaining text budget accounts for measured heading, all choices and card spacing',()=>{
 const height=620,padding=12,heading=55,choices=66;
 const available=readingBodySpace(height,padding,heading,choices);
 assert.equal(available,441);
 assert.equal(readingBodySpace(height,padding,heading+25,choices+60),available-85);
 assert.equal(readingBodySpace(100,padding,heading,choices),0);
});
