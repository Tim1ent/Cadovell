const BIN_SHIFT = 3;
const CHANNEL_BINS = 256 >> BIN_SHIFT;
const SHADE_DISTANCE = 20;
const BIN_RADIUS = Math.ceil(SHADE_DISTANCE / (1 << BIN_SHIFT));
const MAX_SAMPLE_EDGE = 768;

const binIndex = (red, green, blue) => (red * CHANNEL_BINS + green) * CHANNEL_BINS + blue;
const pixelBin = (r, g, b) => binIndex(r >> BIN_SHIFT, g >> BIN_SHIFT, b >> BIN_SHIFT);
const distanceSquared = (a, r, g, b) => (a.red - r) ** 2 + (a.green - g) ** 2 + (a.blue - b) ** 2;

function visitNearbyShades(bins, group, visit) {
  const r = Math.floor(group.red) >> BIN_SHIFT;
  const g = Math.floor(group.green) >> BIN_SHIFT;
  const b = Math.floor(group.blue) >> BIN_SHIFT;
  for (let red = Math.max(0, r - BIN_RADIUS); red <= Math.min(CHANNEL_BINS - 1, r + BIN_RADIUS); red++) {
    for (let green = Math.max(0, g - BIN_RADIUS); green <= Math.min(CHANNEL_BINS - 1, g + BIN_RADIUS); green++) {
      for (let blue = Math.max(0, b - BIN_RADIUS); blue <= Math.min(CHANNEL_BINS - 1, b + BIN_RADIUS); blue++) {
        const neighbor = bins[binIndex(red, green, blue)];
        if (neighbor && !neighbor.claimed && distanceSquared(group, neighbor.red, neighbor.green, neighbor.blue) <= SHADE_DISTANCE ** 2) {
          visit(neighbor);
        }
      }
    }
  }
}

export function coverPalette(pixels, limit = 3) {
  const bins = new Array(CHANNEL_BINS ** 3);
  const occupied = [];
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (!alpha) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const key = pixelBin(r, g, b);
    let group = bins[key];
    if (!group) {
      group = { key, area: 0, red: 0, green: 0, blue: 0 };
      bins[key] = group;
      occupied.push(group);
    }
    group.area += alpha;
    group.red += r * alpha;
    group.green += g * alpha;
    group.blue += b * alpha;
  }

  for (const group of occupied) {
    group.red /= group.area;
    group.green /= group.area;
    group.blue /= group.area;
  }

  // After selecting a color, remove its shades from subsequent area counts.
  const selected = [];
  while (selected.length < limit) {
    let dominant;
    let largestArea = 0;
    for (const group of occupied) {
      if (group.claimed) continue;
      let area = 0;
      visitNearbyShades(bins, group, neighbor => { area += neighbor.area; });
      if (area > largestArea ||
          (area === largestArea && (group.area > dominant.area || (group.area === dominant.area && group.key < dominant.key)))) {
        largestArea = area;
        dominant = group;
      }
    }
    if (!dominant) break;
    visitNearbyShades(bins, dominant, neighbor => { neighbor.claimed = true; });
    dominant.closestDistance = Infinity;
    selected.push(dominant);
  }

  // Pick sampled shades so every swatch occurs in the artwork.
  const representatives = new Map(selected.map(group => [group.key, group]));
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (!pixels[i + 3]) continue;
    const group = representatives.get(pixelBin(r, g, b));
    if (!group) continue;
    const distance = distanceSquared(group, r, g, b);
    const rgb = (r << 16) | (g << 8) | b;
    if (distance < group.closestDistance || (distance === group.closestDistance && rgb < group.color)) {
      group.closestDistance = distance;
      group.color = rgb;
    }
  }
  return selected.map(group => '#' + group.color.toString(16).padStart(6, '0'));
}

export function dominantCoverColor(pixels) {
  return coverPalette(pixels, 1)[0] ?? null;
}

async function fetchCover(url, signal) {
  const response = await fetch(url, { credentials: 'omit', signal });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    await response.body?.cancel();
    throw Error('封面不可用');
  }
  return response.blob();
}

export async function coverBytes(cover, signal) {
  const url = new URL(cover, window.location.href);
  const remote = url.protocol === 'https:' && url.origin !== window.location.origin;
  const fromServer = '/api/music/cover?' + new URLSearchParams({ url: url.href });
  let imageBytes;
  if (remote && url.hostname === 'y.gtimg.cn') {
    imageBytes = await fetchCover(fromServer, signal);
  } else {
    try {
      imageBytes = await fetchCover(url, signal);
    } catch (error) {
      if (!remote || signal.aborted) throw error;
      imageBytes = await fetchCover(fromServer, signal);
    }
  }

  return imageBytes;
}

export async function readCoverPalette(cover, signal) {
  const imageUrl = URL.createObjectURL(await coverBytes(cover,signal));
  try {
    const image = new Image();
    image.src = imageUrl;
    await image.decode();
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, MAX_SAMPLE_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
    const colors=coverPalette(pixels);
    const ink=inkCandidates(pixels,canvas.width);
    return {colors,ink:ink.length?ink:colors.map(color=>({color,area:1,edge:0,stroke:0}))};
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

// Score narrow, repeated strokes between similar contrasting surroundings.
// Keep actual cover samples so the accent stays faithful to the artwork.
export function inkCandidates(pixels, width) {
  const height=pixels.length/(4*width), groups=new Map();
  const diff=(i,j)=>Math.abs(pixels[i]-pixels[j])+Math.abs(pixels[i+1]-pixels[j+1])+Math.abs(pixels[i+2]-pixels[j+2]);
  const paired=(i,step)=>pixels[i-step+3]>=192 && pixels[i+step+3]>=192 &&
    diff(i,i-step)>180 && diff(i,i+step)>180 && diff(i-step,i+step)<95;
  const maxGap=Math.max(2,Math.min(12,Math.round(Math.min(width,height)/48)));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    if(pixels[i+3]<192)continue;
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    const key=(r>>4)*256+(g>>4)*16+(b>>4);
    let group=groups.get(key);
    if(!group){
      group={count:0,strokes:0,edges:0,rgb:(r<<16)|(g<<8)|b};
      groups.set(key,group);
    }
    group.count++;
    if((x && diff(i,i-4)>155)||(y && diff(i,i-width*4)>155))group.edges++;
    for(let d=1;d<=maxGap;d*=2){
      if((x>=d && x+d<width && paired(i,4*d))||(y>=d && y+d<height && paired(i,4*d*width))){
        group.strokes++;
        group.rgb=(r<<16)|(g<<8)|b;
        break;
      }
    }
  }
  const minCount=Math.max(4,Math.ceil(width*height*.00006));
  return [...groups.values()].filter(g=>g.count>=minCount).map(g=>({
    color:'#'+g.rgb.toString(16).padStart(6,'0'),
    stroke:g.strokes/Math.sqrt(g.count),edge:g.edges/Math.sqrt(g.count),
    area:g.count/(width*height)
  }));
}

const rgbOf=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
function luminance(color){
  const [r,g,b]=rgbOf(color).map(v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
export function lyricPalette(candidates, background, dominant){
  const paper=luminance(background), cover=luminance(dominant);
  const ranked=candidates.map(({color,stroke,edge,area})=>{
    const l=luminance(color), ratio=contrast(l,paper);
    const score=2.8*Math.log1p(stroke)+Math.log1p(edge)+Math.log2(contrast(l,cover))+
      1.6*Math.log2(ratio)+Math.sqrt(area);
    return {color,score,ratio,rgb:rgbOf(color)};
  }).sort((a,b)=>b.score-a.score);
  const chosen=[];
  for(const threshold of [4.5,3]){
    for(const item of ranked){
      if(item.ratio<threshold || chosen.some(c=>Math.hypot(...c.rgb.map((v,i)=>v-item.rgb[i]))<56))continue;
      chosen.push(item);
      if(chosen.length===3)return chosen.map(c=>c.color);
    }
  }
  const colors=chosen.map(c=>c.color);
  // A single-tone cover may contain no readable ink. Derive contrast variants.
  for(const item of ranked.slice(0,16)){
    const target=paper>.179?0:255;
    for(let step=1;step<=10;step++){
      const rgb=item.rgb.map(v=>Math.round(v+(target-v)*step/10));
      const color='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');
      if(contrast(luminance(color),paper)<4.5 || colors.some(c=>Math.hypot(...rgbOf(c).map((v,i)=>v-rgb[i]))<55))continue;
      colors.push(color);
      if(colors.length===3)return colors;
    }
  }
  return colors;
}
