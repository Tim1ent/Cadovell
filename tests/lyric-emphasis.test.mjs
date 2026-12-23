import test from 'node:test';
import assert from 'node:assert/strict';
import {emphasisPlan,accentForPaper,emphasisUsesAccent,lyricColorPlan,lyricWordCandidates} from '../src/lyric-emphasis.js';
import {normalizePreferences,LYRIC_FONTS} from '../src/preferences.js';
import {paginateLyrics} from '../src/lyrics.js';
import {paginateEmphasizedLyrics} from '../src/lyric-layout.js';
import {lyricChoiceKey,normalizeWordChoice} from '../src/lyric-choices.js';
const words='the paper lanterns carry silver light across the quiet ocean tonight'.split(' ').map((text,i)=>({text,time:i,end:i+.7,breakBefore:i===0}));
test('mixed emphasis colors enlarged words while explicit size-only and ordinary words retain base ink',()=>{
 assert.equal(emphasisUsesAccent('size','mixed'),true);assert.equal(emphasisUsesAccent('color','mixed'),true);assert.equal(emphasisUsesAccent('color','color'),true);
 assert.equal(emphasisUsesAccent('size','size'),false);assert.equal(emphasisUsesAccent(null,'mixed'),false);
 const plan=emphasisPlan(words,{selection:'manual',selected:[2],mode:'mixed'});assert.equal(plan[2],'size');assert.ok(emphasisUsesAccent(plan[2],'mixed'));
});
test('manual enlargement targets occurrences including stop words, with no automatic extra sizes or transcript mutation',()=>{
 const repeated=[{text:'the',time:1},{text:'night',time:2},{text:'night',time:3},{text:'。',time:4}];
 const original=structuredClone(repeated);
 assert.deepEqual(emphasisPlan(repeated,{selection:'manual',selected:[0,2,3,999],mode:'size'}),['size',null,'size',null]);
 assert.ok(emphasisPlan(repeated,{selection:'manual',selected:[]}).every(v=>v!=='size'));
 assert.ok(emphasisPlan(repeated,{selection:'manual',selected:[2],enabled:false}).every(v=>v===null));
 assert.deepEqual(repeated,original);
});
test('manual choices remain tied to a song and exact transcript timing, not ephemeral local audio URLs',()=>{
 const track={title:'Original study',artist:'Author',src:'blob:first'};
 const key=lyricChoiceKey(track,words);
 assert.equal(key,lyricChoiceKey({...track,src:'blob:second'},words));
 assert.notEqual(key,lyricChoiceKey({...track,title:'Another song'},words));
 assert.notEqual(key,lyricChoiceKey(track,words.map((w,i)=>i===2?{...w,time:99}:w)));
 assert.deepEqual(normalizeWordChoice({mode:'manual',indices:[2,2,-1,1.2,0,20000]}),{mode:'manual',indices:[0,2],colorMode:'auto',colorIndices:[]});
});

test('manual color selects occurrences independently of enlargement and preserves source/geometry',()=>{
 const source=[{text:'night',time:1},{text:'night',time:2},{text:'the',time:3},{text:'。',time:4}],original=structuredClone(source);
 const effects=emphasisPlan(source,{selection:'manual',selected:[0,1],mode:'mixed'}),before=[...effects];
 assert.deepEqual(lyricColorPlan(source,effects,{selection:'manual',selected:[1,2,3,999],mode:'size'}),[false,true,true,false]);
 assert.deepEqual(lyricColorPlan(source,effects,{selection:'manual',selected:[]}),[false,false,false,false]);
 assert.deepEqual(lyricColorPlan(source,effects,{enabled:false,selection:'manual',selected:[1]}),[false,false,false,false]);
 assert.deepEqual(lyricColorPlan(source,effects),effects.map(e=>emphasisUsesAccent(e,'mixed')));
 assert.deepEqual(source,original);assert.deepEqual(effects,before);
 const choice=normalizeWordChoice({mode:'manual',indices:[0],colorMode:'manual',colorIndices:[2,2,-1,1.5,20000,1]});
 assert.deepEqual(choice,{mode:'manual',indices:[0],colorMode:'manual',colorIndices:[1,2]});
});
test('enlargement multiplier is bounded and preserves previous defaults until explicitly adjusted',()=>{
 assert.equal(normalizePreferences({}).lyricsEmphasisScale,null);
 assert.equal(normalizePreferences({lyricsEmphasisScale:99}).lyricsEmphasisScale,5);
 assert.equal(normalizePreferences({lyricsEmphasisScale:.2}).lyricsEmphasisScale,1.1);
 const p=paginateEmphasizedLyrics({words:words.slice(0,3),width:100,height:300,lineHeight:20,inkHeight:15,measure:(s,scale)=>s.length*5*scale,effects:[null,'size',null],emphasisScale:2.4});
 assert.equal(p.flatMap(p=>p.lineLayouts).find(l=>l.large).scale,2.4);
});
test('editorial emphasis is sparse, deterministic and never changes supplied words or timings',()=>{
 const original=structuredClone(words),options={key:'authored',seed:5};const a=emphasisPlan(words,options);
 assert.deepEqual(a,emphasisPlan(words,options));assert.ok(a.filter(Boolean).length>0);assert.ok(a.filter(Boolean).length<=2);assert.equal(a[0],null);assert.deepEqual(words,original);
 assert.ok(a.every(v=>v===null||['color','size'].includes(v)));
 const many=Array.from({length:20},(_,seed)=>JSON.stringify(emphasisPlan(words,{key:'authored',seed})));assert.ok(new Set(many).size>1);
});
test('disabled and color-only modes do not reserve enlarged rows or highlight punctuation',()=>{
 assert.ok(emphasisPlan(words,{enabled:false}).every(v=>v===null));
 assert.ok(emphasisPlan(words,{mode:'color'}).every(v=>v===null||v==='color'));
 const punctuation=[{text:'。'},{text:'的'},{text:'光芒',time:2,end:4}];assert.deepEqual(emphasisPlan(punctuation,{mode:'size'}),[null,null,'size']);
});

test('random enlargement recognizes complete words across timed characters and allows common single-character nouns', () => {
  const source = Array.from('月光我风啊').map((text, i) => ({
    text, time: i * .5, breakBefore: i >= 2,
  }));
  const before = structuredClone(source);
  assert.deepEqual(lyricWordCandidates(source).map(({ start, end, text }) => [start, end, text]), [
    [0, 2, '月光'], [3, 4, '风'],
  ]);
  assert.deepEqual(emphasisPlan(source, { mode: 'size' }), ['size', 'size', null, 'size', null]);
  assert.deepEqual(source, before);
  const vocabulary = ['can', 'the', '我们', '仿佛'].map(text => ({ text, breakBefore: true }));
  assert.deepEqual(emphasisPlan(vocabulary, { mode: 'size' }), vocabulary.map(() => 'size'));
});

test('automatic layout keeps the original timed fragments of a chosen word in one enlarged row', () => {
  const source = [{ text: '月', time: 1 }, { text: '光', time: 2 }, { text: '啊', time: 3 }];
  const pages = paginateEmphasizedLyrics({
    words: source, width: 20, height: 100, lineHeight: 14, inkHeight: 10,
    measure: (text, scale) => text.length * 15 * scale, effects: ['size', 'size', null],
    wholeWords: new Map([[0, 2]]), fillEmphasis: true,
  });
  assert.deepEqual(pages[0].lines, [[0, 1], [2]]);
  assert.equal(pages[0].lineLayouts[0].large, true);
  assert.equal(pages[0].lineLayouts[0].wraps, 1);
  assert.equal(pages[0].lineLayouts[1].large, undefined);
});
test('accent color retains adequate contrast on light and dark custom backgrounds',()=>{
 const luminance=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
 for(const paper of ['#ffffff','#191c20','#dce7df','#c83245']){const accent=accentForPaper('#c83245',paper),a=luminance(accent),b=luminance(paper);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);}
});
test('removed fonts fall back to the original sans without changing other preferences',()=>{
 assert.ok(!LYRIC_FONTS.some(f=>['fraunces','xiaowei'].includes(f.id)));
 for(const lyricsFont of ['fraunces','xiaowei'])assert.equal(normalizePreferences({lyricsFont}).lyricsFont,'sans');
 const p=normalizePreferences({lyricsFont:'sans',lyricsEmphasisMode:'color',lyricsAccent:'#FF6677',lyricsEmphasisSeed:9});assert.equal(p.lyricsFont,'sans');assert.equal(p.lyricsEmphasisMode,'color');assert.equal(p.lyricsAccent,'#ff6677');assert.equal(p.lyricsEmphasisSeed,9);
 const bad=normalizePreferences({lyricsEmphasisMode:'url()',lyricsAccent:'red',lyricsEmphasisSeed:-1});assert.equal(bad.lyricsEmphasisMode,'mixed');assert.equal(bad.lyricsEmphasisSeed,0);assert.equal(bad.lyricsAccent,'#c83245');
});

test('plain and color-only pagination match the original layout exactly',()=>{
 const options={words,width:80,height:60,lineHeight:15,measure:(text,scale)=>text.length*5*scale,inkHeight:12};
 const original=paginateLyrics(words,80,60,15,text=>text.length*5,12);
 assert.deepEqual(paginateEmphasizedLyrics({...options,effects:words.map(()=>null)}),original);
 assert.deepEqual(paginateEmphasizedLyrics({...options,effects:words.map(()=> 'color')}),original);
});

test('measured rows reserve every wrap of a wide word before placing the next lyric', () => {
  const source = [{ text: 'WWWWWWW', time: 1 }, { text: 'if', time: 2 }];
  const options = {
    words: source, width: 10, height: 100, lineHeight: 12, inkHeight: 10, gap: 2,
    measure: (text, scale) => Array.from(text).reduce((width, letter) => width + (letter === 'W' ? 6 : 2), 0) * scale,
    normalMetrics: () => ({ inkHeight: 10, lineHeight: 12, ascent: 8 }),
  };
  const pages = paginateEmphasizedLyrics(options);
  assert.deepEqual(pages[0].lines, [[0], [1]]);
  assert.equal(pages[0].lineLayouts[0].wraps, 7);
  assert.equal(pages[0].lineLayouts[1].top, 84);
  assert.deepEqual(paginateEmphasizedLyrics({ ...options, height: 90 }).map(page => page.lines), [[[0]], [[1]]]);
});

test('tall display emphasis fits its own ink metrics and never changes ordinary neighbors or source onsets',()=>{
 const supplied=[{text:'quiet',time:1},{text:'MIDNIGHT',time:2},{text:'street',time:3}];
 const original=structuredClone(supplied);
 const pages=paginateEmphasizedLyrics({words:supplied,width:120,height:100,lineHeight:20,inkHeight:14,gap:6,effects:[null,'size',null],
   measure:(text,scale,large)=>text.length*(large?10:6)*scale,largeMetrics:()=>({inkHeight:110,lineHeight:130})});
 const large=pages.flatMap(p=>p.lineLayouts).find(row=>row.large);
 assert.ok(large.scale*110<=100.5);assert.ok(large.scale<1.5);
 assert.deepEqual(pages.flatMap(p=>p.lines),[[0],[1],[2]]);assert.deepEqual(supplied,original);
});

test('enlarged words occupy their own rows without inflating ordinary widths or gaps',()=>{
 const source='one two bright three four five six'.split(' ').map((text,i)=>({text,time:i}));
 const original=structuredClone(source),gap=4;
 const pages=paginateEmphasizedLyrics({words:source,width:15,height:65,lineHeight:14,inkHeight:10,gap,
   measure:(text,scale)=>text.length*scale,effects:[null,null,'size',null,null,null,null]});
 const lines=pages.flatMap(p=>p.lines),layouts=pages.flatMap(p=>p.lineLayouts);
 assert.deepEqual(lines,[[0,1],[2],[3,4,5],[6]]);
 assert.deepEqual(layouts.map(v=>v.scale),[1,1.5,1,1]);
 for(const p of pages)for(let row=1;row<p.lines.length;row++){
   const prev=p.lineLayouts[row-1],current=p.lineLayouts[row];
   assert.equal(current.top-prev.top-10*prev.scale,gap);
 }
 assert.deepEqual(source,original);
});

test('large rows paginate at their true height, preserve gaps and handle interludes and wrapped words',()=>{
 const source=Array.from({length:16},(_,i)=>({text:i===3?'abcdefghijklmnop':'word',time:i<10?i:i+12,breakBefore:i%4===0}));
 const effects=source.map((_,i)=>i===3||i===8?'size':null);
 const pages=paginateEmphasizedLyrics({words:source,width:10,height:50,lineHeight:12,inkHeight:10,
   gap:2,measure:(text,scale)=>text.length*scale,effects,respectBreaks:false});
 assert.deepEqual(pages.flatMap(p=>p.lines.flat()),source.map((_,i)=>i));
 assert.ok(pages.some(p=>p.start===10));
 for(const p of pages)for(let row=0;row<p.lines.length;row++){
   const layout=p.lineLayouts[row];
   if(layout.scale>1)assert.equal(p.lines[row].length,1);
   assert.ok(layout.top+(10+(layout.wraps-1)*12)*layout.scale<=50.5);
 }
 assert.ok(pages.flatMap(p=>p.lineLayouts).some(l=>l.wraps>1));
});

test('adjacent enlarged words share a row only when the phrase fits without extra width shrinking',()=>{
 const source=['soft','moon','light','falls'].map((text,i)=>({text,time:i+1})),original=structuredClone(source);
 const options={words:source,width:35,height:100,lineHeight:12,inkHeight:10,measure:(s,scale)=>s.length*scale,effects:[null,'size','size',null],emphasisScale:2,fitWordsToWidth:true};
 const wide=paginateEmphasizedLyrics(options);assert.deepEqual(wide.flatMap(p=>p.lines),[[0],[1,2],[3]]);assert.equal(wide[0].lineLayouts[1].scale,2);
 const narrow=paginateEmphasizedLyrics({...options,width:15});assert.deepEqual(narrow.flatMap(p=>p.lines),[[0],[1],[2],[3]]);assert.deepEqual(narrow[0].lineLayouts.filter(r=>r.large).map(r=>r.scale),[2,2]);assert.deepEqual(source,original);
});
test('joined emphasis honors phrase boundaries and interludes while reserving the complete row before reveal',()=>{
 const source=[{text:'UP',time:1,end:2},{text:'glow',time:2,breakBefore:true},{text:'AFTER',time:20}];
 const opts={words:source,width:200,height:70,lineHeight:14,inkHeight:10,measure:(s,scale)=>s.length*scale,effects:['size','size','size'],largeMetrics:s=>({inkHeight:s.includes(' ')?30:20,lineHeight:30}),emphasisScale:2};
 assert.deepEqual(paginateEmphasizedLyrics(opts).flatMap(p=>p.lines),[[0],[1],[2]]);
 const flow=paginateEmphasizedLyrics({...opts,respectBreaks:false});assert.deepEqual(flow.flatMap(p=>p.lines),[[0,1],[2]]);assert.equal(flow[0].lineLayouts[0].scale,2);assert.equal(flow[1].start,2);
});

test('centered emphasis fills consecutive rows after an anchor until page capacity or an interlude', () => {
  const source = 'mist glow dawn moon dusk wind rain tide echo rest'.split(' ').map((text, i) => {
    const time = i < 6 ? i : i + 10;
    return { text, time, end: time + .7 };
  });
  const effects = source.map((_, i) => i === 0 ? 'size' : null);
  const options = {
    words: source, width: 20, height: 54, lineHeight: 12, inkHeight: 10, gap: 2,
    measure: (text, scale) => text.length * scale, effects, emphasisScale: 2,
  };
  const pages = paginateEmphasizedLyrics({ ...options, fillEmphasis: true });
  const enlarged = list => list.flatMap(page =>
    page.lines.filter((_, row) => page.lineLayouts[row].large).flat(),
  );
  assert.deepEqual(enlarged(pages), [0, 1, 2, 3]);
  assert.deepEqual(pages[0].lines, [[0, 1], [2, 3], [4, 5]]);
  assert.equal(pages[1].start, 6);
  assert.deepEqual(enlarged(paginateEmphasizedLyrics({ ...options, height: 130, fillEmphasis: true })), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(enlarged(paginateEmphasizedLyrics(options)), [0]);
  assert.deepEqual(effects, source.map((_, i) => i === 0 ? 'size' : null));
});
test('normal size and emphasis font preferences migrate independently and accept only known choices',()=>{
 assert.equal(normalizePreferences({}).lyricsTextScale,1);assert.equal(normalizePreferences({}).lyricsEmphasisFont,'auto');
 assert.equal(normalizePreferences({lyricsTextScale:9}).lyricsTextScale,2);assert.equal(normalizePreferences({lyricsTextScale:.1}).lyricsTextScale,.5);
 const p=normalizePreferences({lyricsTextScale:1.35,lyricsFont:'neon',lyricsEmphasisFont:'huiwen',lyricsEmphasisScale:2.4});assert.equal(p.lyricsFont,'neon');assert.equal(p.lyricsEmphasisFont,'huiwen');assert.equal(p.lyricsTextScale,1.35);assert.equal(p.lyricsEmphasisScale,2.4);
 assert.equal(normalizePreferences({lyricsEmphasisFont:'url(x)'}).lyricsEmphasisFont,'auto');
});
