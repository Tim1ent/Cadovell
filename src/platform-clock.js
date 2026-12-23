export function createPlatformClock(now=Date.now) {
  let last,anchor;
  return {
    reset(){last=anchor=null;},
    update(sample) {
      const received=now();
      const measured=Number.isFinite(sample.sampledAt)?sample.sampledAt:received;
      if(!Number.isFinite(sample.time) || sample.time<0 || (last&&measured<last.measured))return false;
      const advancing=sample.playing && sample.advancing!==false;
      if (sample.precise || !last || !advancing || !last.advancing ||
        sample.time<last.time || sample.time-last.time>1) {
        anchor={time:sample.time,measured};
      } else if(sample.time>last.time) {
        // A displayed whole second only tells us that its boundary passed between samples.
        anchor={time:sample.time,measured:(Math.max(last.measured,measured-300)+measured)/2};
      }
      last={...sample,advancing,measured};
      return true;
    },
    get currentTime(){
      if(!anchor)return 0;
      if(!last.advancing)return last.time;
      const current=now();
      const age=Math.max(0,Math.min(current,last.measured+300)-anchor.measured);
      const estimate=anchor.time+age/1000*(last.rate||1);
      const limit=last.precise?Infinity:last.time+0.999;
      return Math.min(last.duration||Infinity,limit,estimate);
    },
  };
}
