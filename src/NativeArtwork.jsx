import {useEffect,useState} from 'react';
import {MusicNotes} from '@phosphor-icons/react';

export function NativeArtwork({src,alt='',...props}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[src]);
  return src&&!failed
    ? <img {...props} src={src} alt={alt} draggable="false" onError={()=>setFailed(true)}/>
    : <span className="native-cover-placeholder" role="img" aria-label={alt||'无专辑封面'}><MusicNotes weight="fill" aria-hidden="true"/></span>;
}
