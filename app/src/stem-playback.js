export const trackAudioKey=track=>track.provider&&!track.boundLocal?`${track.provider}:${track.remoteId}`:track.src;
export const playbackResult=(track,result)=>result&&(!result.sourceKey||result.sourceKey===trackAudioKey(track))?result:null;

// The original media element remains the clock for controls and lyrics. Stem
// elements follow it, avoiding cross-origin Web Audio restrictions on originals.
export class StemPlaybackEngine{
  constructor({master,stems,volume=1,onMode=()=>{},onError=()=>{},raf=fn=>requestAnimationFrame(fn),caf=id=>cancelAnimationFrame(id)}){
    Object.assign(this,{master,stems,volume,onMode,onError,raf,caf});
    this.mode='original';this.sequence=0;this.disposed=false;this.listeners=[];this.buffering=false;this.stallTimers=new Map();
    for(const a of Object.values(stems))a.volume=0;
    master.volume=volume;
    const listen=(a,event,fn)=>{a.addEventListener(event,fn);this.listeners.push(()=>a.removeEventListener(event,fn));};
    listen(master,'play',()=>this.resume());
    listen(master,'playing',()=>{this.buffering=false;this.resume();});
    listen(master,'pause',()=>this.pause());
    listen(master,'waiting',()=>{this.buffering=true;this.pause();});
    listen(master,'ended',()=>this.reset());
    listen(master,'emptied',()=>this.reset());
    listen(master,'seeking',()=>this.sync(true));
    listen(master,'seeked',()=>{this.sync(true);if(!master.paused)this.resume();});
    listen(master,'ratechange',()=>this.sync(true));
    listen(master,'timeupdate',()=>this.sync(false));
    for(const [mode,a] of Object.entries(stems)){
      listen(a,'error',()=>{if(this.mode===mode||this.loading===mode)this.fail(Object.assign(Error('音轨读取失败'),{code:'STEM_MEDIA',mediaCode:a.error?.code}));});
      const stalled=()=>{if(this.mode!==mode||master.paused||this.stallTimers.has(mode))return;this.stallTimers.set(mode,setTimeout(()=>{this.stallTimers.delete(mode);if(this.mode===mode&&!master.paused)this.fail(Object.assign(Error('音轨缓冲超时'),{code:'STEM_BUFFERING'}));},8000));};
      listen(a,'stalled',stalled);listen(a,'waiting',stalled);
      for(const event of ['playing','canplay','seeked'])listen(a,event,()=>{clearTimeout(this.stallTimers.get(mode));this.stallTimers.delete(mode);});
    }
  }
  sync(force=false){
    const a=this.stems[this.mode];if(!a)return;
    a.playbackRate=this.master.playbackRate;
    if(a.readyState>0&&Math.abs(a.currentTime-this.master.currentTime)>(force ? .015 : .12)){
      a.currentTime=Math.min(this.master.currentTime,Number.isFinite(a.duration)?Math.max(0,a.duration-.001):this.master.currentTime);
    }
  }
  levels(){return {original:this.master,...this.stems};}
  finishVolumes(){for(const [mode,a] of Object.entries(this.levels())){a.volume=mode===this.mode?this.volume:0;if(mode!=='original'&&mode!==this.mode)a.pause();}}
  setVolume(volume){this.volume=volume;if(!this.frame)this.finishVolumes();}
  pause(){for(const a of Object.values(this.stems))a.pause();for(const timer of this.stallTimers.values())clearTimeout(timer);this.stallTimers.clear();}
  async playStem(a,sequence){
    for(let attempt=0;attempt<2;attempt++){
      try{await a.play();return;}
      catch(error){
        if(error.name!=='AbortError')throw error;
        if(this.disposed||sequence!==this.sequence||this.master.paused||this.buffering)return;
        if(attempt)throw Object.assign(error,{code:'STEM_INTERRUPTED'});
      }
    }
  }
  async resume(){
    const mode=this.mode,a=this.stems[mode];if(!a||!a.paused||this.master.paused)return;
    const sequence=this.sequence;this.sync(true);
    try{await this.playStem(a,sequence);if(this.disposed||this.master.paused)a.pause();else if(sequence===this.sequence)this.sync(true);else if(this.mode!==mode&&this.loading!==mode)a.pause();}
    catch(error){if(!this.disposed&&sequence===this.sequence&&!this.master.paused)this.fail(error);}
  }
  reset(){this.sequence++;this.loading=null;this.caf(this.frame);this.frame=null;this.mode='original';this.pause();this.finishVolumes();this.onMode('original');}
  fail(error){const mode=this.loading&&this.loading!=='original'?this.loading:this.mode;this.reset();this.onError(error,mode);}
  async choose(mode){
    const sequence=++this.sequence;this.loading=mode;
    const a=this.stems[mode];
    try{
      if(a){
        if(a.error)throw Object.assign(Error('音轨读取失败'),{code:'STEM_MEDIA',mediaCode:a.error.code});
        // Metadata arrives before audio decoding; wait without silencing the
        // currently audible source. The original continues at its own clock.
        if(a.readyState===0)await new Promise((resolve,reject)=>{
          const done=()=>{a.removeEventListener('loadedmetadata',ready);a.removeEventListener('error',bad);clearTimeout(timer);};
          const ready=()=>{done();resolve();},bad=()=>{done();reject(Error('media'));};
          const timer=setTimeout(bad,12000);a.addEventListener('loadedmetadata',ready);a.addEventListener('error',bad);
          if(a.networkState===0||a.networkState===3)a.load();
        });
        if(this.disposed||sequence!==this.sequence)return false;
        a.currentTime=Math.min(this.master.currentTime,Math.max(0,a.duration-.001));a.playbackRate=this.master.playbackRate;
        if(!this.master.paused&&!this.buffering)await this.playStem(a,sequence);
      }
      if(this.disposed||sequence!==this.sequence){if(a&&this.mode!==mode&&this.loading!==mode)a.pause();return false;}
      if(this.master.paused)a?.pause();
      this.loading=null;this.mode=mode;this.sync(true);this.onMode(mode);
      this.caf(this.frame);this.frame=null;
      if(this.master.paused){this.finishVolumes();return true;}
      const sources=this.levels(),initial=Object.fromEntries(Object.entries(sources).map(([key,value])=>[key,value.volume]));
      let start;
      const fade=now=>{
        if(this.disposed||sequence!==this.sequence)return;
        start??=now;const ratio=Math.min(1,(now-start)/90);
        for(const [key,value] of Object.entries(sources))value.volume=Math.max(0,Math.min(1,initial[key]+((key===mode?this.volume:0)-initial[key])*ratio));
        if(ratio<1)this.frame=this.raf(fade);else{this.frame=null;this.finishVolumes();}
      };
      this.frame=this.raf(fade);return true;
    }catch(error){if(!this.disposed&&sequence===this.sequence)this.fail(error);return false;}
  }
  dispose(){this.disposed=true;this.sequence++;this.caf(this.frame);this.listeners.forEach(fn=>fn());this.pause();this.master.volume=this.volume;}
}
