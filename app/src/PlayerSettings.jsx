import { useRef, useState } from "react";
import { Check, Play, Plus, ArrowClockwise,Palette } from "@phosphor-icons/react";
import { FINISHES, WHEEL_SOUNDS, LYRIC_MODES, LYRIC_COLOR_SWATCHES, applyLyricColorExample, selectLyricSwatch, setLyricPickerColor } from "./preferences.js";
import { CoverFontPicker } from './CoverFontPicker.jsx';
import { LyricRevealPicker } from './LyricRevealPicker.jsx';
import { CloudImport } from "./CloudImport.jsx";
import { lyricStatusText, lyricTimingLabel } from "./track-lyrics.js";
import { lazy, Suspense } from 'react';
import { VocalSeparation } from './VocalSeparation.jsx';
import { NeteaseAccount } from './NeteaseAccount.jsx';
import { WebAccounts } from './WebAccounts.jsx';
import {LyricEmphasisControls} from './LyricEmphasisControls.jsx';
import {FontPicker} from './FontPicker.jsx';
import { CoverColorRecommendations } from './CoverColorRecommendations.jsx';
import { FLOATING_SIZES } from './floating-player.js';

const TABS = [
  ["appearance", "外观"],
  ["lyrics", "歌词"],
  ["music", "音乐"],
  ["sound", "声音"],
  ["controls", "操作"],
];
const LocalAlignment = lazy(() => import('./LocalAlignment.jsx').then(module => ({ default: module.LocalAlignment })));
const mobile = import.meta.env.MODE==='mobile';
const desktop = !mobile && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const SENSOR_COPY = {
  off: "横过来浏览专辑，竖起来回到播放页。",
  requesting: "请在浏览器提示中允许访问。",
  waiting: "把手机竖起来，再轻轻横转。",
  active: "已开启，握持方向稳定后自动切换。",
  denied: "未获授权。允许“动作与方向”访问后可重试。",
  insecure: "请通过 HTTPS 打开此页面，再开启感应。",
  unsupported: "当前浏览器不支持重力感应，仍可手动旋转。",
  unavailable: "没有收到传感器数据，仍可使用手动旋转。",
};

function LyricSwatches({ label, inputLabel, field, prefs, setPrefs }) {
  const { selected, custom } = prefs.lyricSwatches[field];
  return (
    <div className="lyric-color-picker">
      <span>{label}</span>
      <div className="lyric-swatches">
        {LYRIC_COLOR_SWATCHES[field].map((slot, index) => {
          const color = custom[slot] ?? slot;
          return (
            <button
              key={slot}
              type="button"
              aria-label={`${label} ${index + 1}：${color}`}
              title={color}
              aria-pressed={selected === slot}
              style={{ background: color }}
              onClick={() => setPrefs(value => selectLyricSwatch(value, field, slot))}
            />
          );
        })}
        <label className="lyric-palette" title={selected ? '调整当前配色并自动保存' : `${label}调色盘`}>
          <Palette size={18} />
          <input
            type="color"
            aria-label={inputLabel}
            value={prefs[field]}
            onChange={event => {
              const color = event.target.value;
              setPrefs(value => setLyricPickerColor(value, field, color));
            }}
          />
        </label>
      </div>
    </div>
  );
}

export function PlayerSettings({
  coverAnalysis,
  open,
  tab,
  setTab,
  prefs,
  setPrefs,
  phonePortrait,
  chooseMobileLyricOrientation,
  previewSound,
  track,
  hasTrack=true,
  importRemote, importFiles,
  importPlaylist,
  playlistTracks,
  playPlaylistSong,
  neteaseConnection,
  webAccounts,
  onWebSong,
  onNeteaseImport,
  onOfficialNeteasePlay,
  importDraft,
  openImportDraft,
  importedSongs,
  onNeteaseChange,
  bindRemote,
  refreshLyrics,
  retryAutomaticLyrics,
  setLyricOffset,
  alignmentSrc,
  applyAlignment,
  alignmentBackup,
  gravity,
  rotate,
  floatingPlayer,
  enterPureMode,
  separation,
  onVocalPreview,
  selectableWords,
  wordChoice,
  changeWordChoice,
  wordChoiceKey,
}) {
  const [shortcutError, setShortcutError] = useState("");
  const alignmentAudioRef = useRef(null);
  const tabs = TABS;
  function setSound(id) {
    setPrefs((v) => ({ ...v, sound: id, clicks: true }));
    previewSound(id);
  }
  return (
    <>
      <input ref={alignmentAudioRef} type="file" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg,.opus,.aac" className="file-input" aria-label="关联同版本音频来对齐歌词" onChange={bindRemote}/>
      <div className="settings-tabs" role="tablist" aria-label="随身听设置" style={{gridTemplateColumns:`repeat(${tabs.length}, minmax(0, 1fr))`}}>
        {tabs.map(([id, label], i) => (
          <button
            role="tab"
            key={id}
            id={`tab-${id}`}
            aria-controls={tab === id ? `panel-${id}` : undefined}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const next =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? tabs.length - 1
                      : (i + (e.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
                setTab(tabs[next][0]);
                e.currentTarget.parentElement.children[next].focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Preserve the detailed separation panel and its standalone previews. */}
      <section
        className="settings-panel"
        id="panel-sound"
        role="tabpanel"
        aria-labelledby="tab-sound"
        hidden={tab !== 'sound'}
      >
            <div className="preference-row sound-switch">
              <span>转轮声</span>
              <button
                className={prefs.clicks ? "is-on" : ""}
                aria-label="转轮声"
                aria-pressed={prefs.clicks}
                onClick={() => setPrefs((v) => ({ ...v, clicks: !v.clicks }))}
              >
                {prefs.clicks ? <Check size={14} /> : null}
              </button>
            </div>
            <div className="wheel-select">
              <label htmlFor="wheel-choice">音效</label>
              <select id="wheel-choice" value={prefs.sound} onChange={e=>setSound(e.target.value)}>
                {WHEEL_SOUNDS.map(sound=><option key={sound.id} value={sound.id}>{sound.name}</option>)}
              </select>
              <button aria-label="试听转轮声" onClick={()=>previewSound(prefs.sound)}><Play size={14} weight="fill"/></button>
            </div>
            <label className="dialog-volume">
              <span>转轮音量</span>
              <input
                aria-label="转轮音量"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={prefs.soundVolume}
                onChange={(e) =>
                  setPrefs((v) => ({
                    ...v,
                    soundVolume: Number(e.target.value),
                  }))
                }
              />
              <output>{Math.round(prefs.soundVolume * 100)}%</output>
            </label>
        {desktop && <div className="sound-stems">
        <VocalSeparation track={track} separation={separation} open={open && tab === 'sound'} onPreview={onVocalPreview} onMusic={()=>alignmentAudioRef.current?.click()}/>
        </div>}
      </section>
      {tab !== 'sound' && (
      <section
        className="settings-panel"
        id={`panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        key={tab}
      >
        {tab === "appearance" && (
          <>
            <div className="section-label">
              <span>机身配色</span>
              <span>{FINISHES.find((f) => f.id === prefs.finish).name}</span>
            </div>
            <div className="finish-preview">
              <div className="device-mini">
                <img
                  src={`/assets/device-${prefs.finish}.webp`}
                  alt={`${FINISHES.find((f) => f.id === prefs.finish).name}机身预览`}
                />
                <div className="preview-display">
                  <img src={track.cover} alt="" />
                </div>
              </div>
            </div>
            <div
              className="finish-options"
              role="group"
              aria-label="经典机身配色"
            >
              {FINISHES.map((f) => (
                <button
                  key={f.id}
                  className={prefs.finish === f.id ? "selected" : ""}
                  style={{ "--swatch": f.color }}
                  aria-label={`选择${f.name}机身`}
                  aria-pressed={prefs.finish === f.id}
                  title={f.name}
                  onClick={() => setPrefs((v) => ({ ...v, finish: f.id }))}
                >
                  <span>
                    {prefs.finish === f.id ? (
                      <Check size={13} weight="bold" />
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {tab === "controls" && (
          <>
            {/Electron\//.test(navigator.userAgent)&&<button className="sensor-button" onClick={()=>window.dispatchEvent(new Event("cadovell-engines"))}>本机音频组件</button>}
            {floatingPlayer.supported && <section className="floating-player-settings" aria-label="桌面悬浮播放器">
              <div className="section-label"><span>悬浮播放器</span></div>
                  <button
                    type="button"
                    className="sensor-button"
                    onClick={floatingPlayer.isOpen ? floatingPlayer.close : floatingPlayer.open}
                  >
                    {floatingPlayer.isOpen ? '关闭悬浮窗' : '打开悬浮窗'}
                  </button>
                  <div className="floating-player-options">
                    <div className="floating-player-option">
                      <span>方向</span>
                      <div className="lyrics-modes" role="group" aria-label="悬浮播放器方向">
                        {Object.entries({ portrait: '竖放', landscape: '横放' }).map(([orientation, label]) => (
                          <button
                            key={orientation}
                            type="button"
                            aria-pressed={prefs.floatingOrientation === orientation}
                            onClick={() => setPrefs(value => ({ ...value, floatingOrientation: orientation }))}
                          >{label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="floating-player-option">
                      <span>尺寸</span>
                      <div className="lyrics-modes" role="group" aria-label="悬浮播放器尺寸">
                        {FLOATING_SIZES.map((scale, size) => (
                          <button
                            key={scale}
                            type="button"
                            aria-pressed={prefs.floatingSize === size}
                            onClick={() => setPrefs(value => ({ ...value, floatingSize: size }))}
                          >{['小', '中', '大'][size]}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="preference-row">
                    <span>切到后台时自动打开</span>
                    <button
                      type="button"
                      aria-label="切到后台时自动打开悬浮窗"
                      aria-pressed={prefs.floatingAuto}
                      className={prefs.floatingAuto ? 'is-on' : ''}
                      onClick={() => setPrefs(value => ({ ...value, floatingAuto: !value.floatingAuto }))}
                    >
                      {prefs.floatingAuto && <Check size={14} />}
                    </button>
                  </div>
                  {floatingPlayer.error && <p className="shortcut-error" role="alert">{floatingPlayer.error}</p>}
            </section>}
            <details className="settings-section" >
              <summary>键盘快捷键</summary>
            <label className="shortcut-row">
              <span>横竖切换</span>
              <input
                aria-label="横竖切换快捷键"
                className="shortcut-input"
                value={prefs.rotateKey}
                readOnly
                onFocus={() => setShortcutError("")}
                onKeyDown={(e) => {
                  if (e.key === "Tab") return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    setShortcutError("");
                    e.currentTarget.blur();
                    return;
                  }
                  if (e.ctrlKey || e.metaKey || e.altKey) return;
                  if (/^[A-BD-RT-Z]$/i.test(e.key)) {
                    setPrefs((v) => ({ ...v, rotateKey: e.key.toUpperCase() }));
                    setShortcutError("");
                    e.currentTarget.blur();
                  } else setShortcutError("请用 C、S 以外的单个字母。");
                }}
              />
            </label>
            <p className="shortcut-error" role="status">
              {shortcutError}
            </p>
            <div className="shortcut-row">
              <span>更换机身配色</span>
              <kbd>C</kbd>
            </div>
            <div className="shortcut-row">
              <span>切换转轮声音</span>
              <kbd>S</kbd>
            </div>
            <div className="shortcut-row">
              <span>选歌 / 播放</span>
              <span className="key-group">
                <kbd>←</kbd>
                <kbd>→</kbd>
                <kbd>Space</kbd>
              </span>
            </div>
            </details>
            {!desktop && (
            <div className="gravity-card" data-sensor-status={gravity.status}>
              <div className="section-label">
                <span>手机重力感应</span>
                <span className={gravity.enabled ? "sensor-active" : ""}>
                  {gravity.enabled ? "已开启" : "手动"}
                </span>
              </div>
              <p role="status">{SENSOR_COPY[gravity.status]}</p>
              <button
                className="sensor-button"
                disabled={gravity.status === "requesting"}
                onClick={gravity.enabled ? gravity.disable : gravity.enable}
              >
                {gravity.enabled
                  ? "关闭重力感应"
                  : gravity.status === "requesting"
                    ? "等待授权…"
                    : "开启重力感应"}
              </button>
            </div>
            )}
            <button className="manual-rotate" onClick={rotate}>
              <ArrowClockwise size={15} />
              <span>手动横竖切换</span>
              <kbd>{prefs.rotateKey}</kbd>
            </button>
          </>
        )}
        {tab === "lyrics" && (
          <>
            <div className="preference-row">
              <span>显示歌词</span>
              <button
                className={prefs.lyricsEnabled ? "is-on" : ""}
                aria-label="显示歌词开关"
                aria-pressed={prefs.lyricsEnabled}
                onClick={() =>
                  setPrefs((v) => ({ ...v, lyricsEnabled: !v.lyricsEnabled }))
                }
              >
                {prefs.lyricsEnabled ? <Check size={14} /> : null}
              </button>
            </div>
            <div className="lyric-appearance">
              <FontPicker label="普通字体" ariaLabel="歌词字体样式" value={prefs.lyricsFont} onChange={value=>setPrefs(v=>({...v,lyricsFont:value,followCoverFont:false}))} prefs={prefs} setPrefs={setPrefs}/>
              <LyricRevealPicker weight={prefs.lyricsWeight} fontId={prefs.followCoverFont&&!coverAnalysis?.match?.review&&coverAnalysis?.match?.ids[0]||prefs.lyricsFont} value={prefs.lyricsReveal} onChange={lyricsReveal=>setPrefs(v=>({...v,lyricsReveal}))}/>
            <details className="settings-section" >
              <summary>封面取字</summary>
              <CoverFontPicker key={coverAnalysis?.key||'none'} analysis={coverAnalysis} prefs={prefs} setPrefs={setPrefs}/>
            </details>
            <details className="settings-section" >
              <summary>字号与比例</summary>
              <label className="lyric-scale-control" htmlFor="lyric-text-scale"><span>普通字体大小</span><output>{Math.round((prefs.lyricsTextScale??1)*100)}%</output><input id="lyric-text-scale" aria-label="普通字体大小" type="range" min=".5" max="2" step=".05" value={prefs.lyricsTextScale??1} onChange={e=>setPrefs(v=>({...v,lyricsTextScale:Number(e.target.value)}))}/></label>
              <div className="lyric-scale-control weight-control">
                <label htmlFor="lyric-weight">歌词粗细</label>
                <button type="button" aria-label="恢复默认粗细" disabled={!prefs.lyricsWeight}
                  onClick={()=>setPrefs(v=>({...v,lyricsWeight:0}))}>
                  {prefs.lyricsWeight ? (prefs.lyricsWeight>0?'+':'')+prefs.lyricsWeight+'%  ↺' : '默认'}
                </button>
                <input id="lyric-weight" type="range" min="-100" max="100" step="5" value={prefs.lyricsWeight??0}
                  onChange={e=>setPrefs(v=>({...v,lyricsWeight:Number(e.target.value)}))}/>
              </div>
              <div className="lyric-shape-controls"><div className="shape-heading"><span>字形比例</span><button onClick={()=>setPrefs(v=>({...v,lyricsScaleX:1,lyricsScaleY:1}))} disabled={(prefs.lyricsScaleX??1)===1&&(prefs.lyricsScaleY??1)===1}>恢复比例</button></div>
                {[['字宽','lyricsScaleX','歌词宽度'],['字高','lyricsScaleY','歌词高度']].map(([label,key,aria])=><label className="lyric-scale-control" key={key}><span>{label}</span><output>{Math.round((prefs[key]??1)*100)}%</output><input aria-label={aria} type="range" min=".5" max="2" step=".05" value={prefs[key]??1} onChange={e=>setPrefs(v=>({...v,[key]:Number(e.target.value)}))}/></label>)}
              </div>
            </details>
            <details className="settings-section"><summary>显示位置</summary>
            <div className="section-label lyrics-mode-label">
              <span>{phonePortrait ? "机身方向" : "显示方式"}</span>
            </div>
            <div
              className="lyrics-modes"
              role="group"
              aria-label="歌词显示方式"
            >
              {phonePortrait ? (
                <>
                  <button aria-pressed={prefs.mobileLyricsOrientation === "portrait"} onClick={() => chooseMobileLyricOrientation("portrait")}>竖放</button>
                  <button aria-pressed={prefs.mobileLyricsOrientation === "landscape"} onClick={() => chooseMobileLyricOrientation("landscape")}>横放</button>
                </>
              ) : LYRIC_MODES.map((mode) => (
                <button
                  key={mode.id}
                  aria-pressed={prefs.lyricsMode === mode.id}
                  onClick={() =>
                    setPrefs((v) => ({
                      ...v,
                      lyricsMode: mode.id,
                      lyricsEnabled: true,
                    }))
                  }
                >
                  {mode.name}
                </button>
              ))}
            </div>
            {phonePortrait && prefs.mobileLyricsOrientation === "landscape" && (
              <div className="preference-row">
                <span>屏内显示歌词</span>
                <button
                  aria-label="屏内显示歌词"
                  aria-pressed={prefs.mobileLyricsInside}
                  className={prefs.mobileLyricsInside ? "is-on" : ""}
                  onClick={() => setPrefs((value) => ({ ...value, lyricsEnabled: true, mobileLyricsInside: !value.mobileLyricsInside }))}
                >{prefs.mobileLyricsInside && <Check size={14} />}</button>
              </div>
            )}
            <div className="preference-row"><span>纯净模式</span><button aria-label="纯净模式开关" aria-pressed={prefs.pureMode} className={prefs.pureMode?'is-on':''} onClick={enterPureMode}>{prefs.pureMode?<Check size={14}/>:null}</button></div>
            </details>
              <details className="settings-section"><summary>配色</summary>
              {(prefs.lyricsFont==='outline'||prefs.lyricsEmphasisFont==='outline')&&<>
                <LyricSwatches label="字体边缘颜色" inputLabel="字体边缘颜色" field="lyricsOutlineColor" prefs={prefs} setPrefs={setPrefs}/>
                <button className="lyric-reshuffle" onClick={()=>setPrefs(v=>applyLyricColorExample(v,{lyricsColor:'#f3f0df',lyricsOutlineColor:'#294571'}))}>使用视频字色</button>
              </>}
              {(prefs.lyricsFont==='neon'||prefs.lyricsEmphasisFont==='neon')&&<button className="lyric-reshuffle" onClick={()=>setPrefs(v=>applyLyricColorExample(v,{lyricsColor:'#f83e36'}))}>霓虹红</button>}
              <LyricSwatches label="背景颜色" inputLabel="页面背景颜色" field="lyricsBackground" prefs={prefs} setPrefs={setPrefs}/>
              <LyricSwatches label="字体颜色" inputLabel="歌词字体颜色" field="lyricsColor" prefs={prefs} setPrefs={setPrefs}/>
              {open && hasTrack && (
                <CoverColorRecommendations
                  cover={track.cover === '/assets/blue-hour.webp' ? null : track.cover}
                  background={prefs.lyricsBackground}
                  foreground={prefs.lyricsColor}
                  onApply={(field, color) => setPrefs(value => applyLyricColorExample(value, { [field]: color }))}
                />
              )}
              </details>
              <details className="lyric-emphasis-settings settings-section"><summary>重点歌词</summary>
                <div className="preference-row"><span>重点词强调</span><button aria-label="重点词随机强调开关" aria-pressed={prefs.lyricsEmphasis} className={prefs.lyricsEmphasis?'is-on':''} onClick={()=>setPrefs(v=>({...v,lyricsEmphasis:!v.lyricsEmphasis}))}>{prefs.lyricsEmphasis?<Check size={14}/>:null}</button></div>
                {prefs.lyricsEmphasis&&<>
                  <LyricEmphasisControls key={wordChoiceKey} words={selectableWords} choice={wordChoice} onChange={changeWordChoice} prefs={prefs} setPrefs={setPrefs} granularity={track.lyrics?.granularity||(track.lyrics?.kind==='demo'?'word':undefined)}/>
                  <label className="lyric-font-picker"><span>强调方式</span><select aria-label="歌词强调方式" value={wordChoice.mode==='manual'&&prefs.lyricsEmphasisMode==='color'?'mixed':prefs.lyricsEmphasisMode} onChange={e=>setPrefs(v=>({...v,lyricsEmphasisMode:e.target.value}))}><option value="mixed">{wordChoice.mode==='manual'?'自选放大＋变色':'随机放大＋变色'}</option>{wordChoice.mode!=='manual'&&<option value="color">只变色</option>}<option value="size">{wordChoice.mode==='manual'?'只放大所选词':'只放大'}</option></select></label>
                  <div className="lyric-color-picker"><span>强调颜色</span><label className="lyric-palette" title="强调颜色调色盘"><Palette size={18}/><input type="color" aria-label="歌词强调颜色" value={prefs.lyricsAccent} onChange={e=>setPrefs(v=>({...v,lyricsAccent:e.target.value,lyricsEmphasisMode:v.lyricsEmphasisMode==='size'?'mixed':v.lyricsEmphasisMode}))}/></label></div>
                  {wordChoice.mode!=='manual'&&<button className="lyric-reshuffle" onClick={()=>setPrefs(v=>({...v,lyricsEmphasisSeed:(v.lyricsEmphasisSeed+1)>>>0}))}><ArrowClockwise size={13}/>换一组重点词</button>}
                </>}
              </details>
            </div>
            {hasTrack&&<details className="settings-section"><summary>歌词同步</summary>
              {track.webProvider && track.lyrics?.granularity!=='word' && track.lyricsStatus!=='instrumental' &&
                <>
                  <button type="button" className="import-button" onClick={()=>alignmentAudioRef.current?.click()}>
                    <Plus size={16}/><span>关联同版本音频来对齐歌词</span>
                  </button>
                </>}
            <div className="lyrics-file-section">
              <strong>{track.title}</strong>
              <span aria-live="polite">{lyricStatusText(track)}</span>
              {track.lyrics?.words?.length && (
                <span className="lyric-precision">
                  {lyricTimingLabel(track)}
                </span>
              )}
              {track.autoLyricsState?.stage === 'error' && (
                <>
                  <p className="lyric-file-error" role="status">{track.autoLyricsState.error}</p>
                  <button type="button" className="lyrics-refetch" onClick={retryAutomaticLyrics}>
                    重新准备歌词
                  </button>
                </>
              )}
              {track.lyricsSource?.origin==='aligned' && track.lyricsSource.referenceSource && (
                <button type="button" className="lyrics-refetch" onClick={retryAutomaticLyrics}>重新逐词对齐</button>
              )}
              {!mobile && (track.provider ||
                (track.local && track.artist !== "Local collection")) &&
                !(
                  track.lyrics?.words?.length &&
                  ["manual", "sidecar", "embedded", "aligned"].includes(
                    track.lyricsSource?.origin,
                  )
                ) && (
                  <button
                    className="lyrics-refetch"
                    onClick={refreshLyrics}
                    disabled={track.lyricsStatus === "loading"}
                  >
                    重新获取自动歌词
                  </button>
                )}
              {track.lyricsStatus === "untimed" && track.lyricsSource?.text && (
                <details className="untimed-lyrics">
                  <summary>查看已读取的歌词</summary>
                  <textarea
                    readOnly
                    value={track.lyricsSource.text}
                    aria-label="未同步歌词文本"
                  />
                  <p>这份歌词没有时间标记。</p>
                </details>
              )}
            </div>
            {track.lyrics?.words?.length &&
              track.lyrics.kind !== "demo" &&
              track.lyrics.granularity !== "word" && (
                <p className="lyric-timing-note">
                  {mobile ? '此歌词只有逐行时间，导入带逐词时间的 LRC 可逐词显示' : track.autoLyrics
                    ? '逐词时间会自动准备并应用。暂不可用时可重试，或展开高级校准。'
                    : '当前来源没有每个词的独立时间。可展开高级校准。'}
                </p>
              )}
            {track.lyrics?.words?.length && (
              <div className="lyric-calibration">
                <label className="section-label" htmlFor="lyric-offset">
                  <span>时间校准</span>
                  <output htmlFor="lyric-offset">
                    {!track.lyricOffsetMs
                      ? "保持原始时间"
                      : `${track.lyricOffsetMs > 0 ? "延后" : "提前"} ${(Math.abs(track.lyricOffsetMs) / 1000).toFixed(2)} 秒`}
                  </output>
                </label>
                <input
                  id="lyric-offset"
                  aria-label="歌词时间校准"
                  type="range"
                  min="-5000"
                  max="5000"
                  step="50"
                  value={track.lyricOffsetMs || 0}
                  onChange={(e) => setLyricOffset(Number(e.target.value))}
                />
                <div className="lyric-calibration-actions">
                  <button
                    onClick={() =>
                      setLyricOffset((track.lyricOffsetMs || 0) - 100)
                    }
                  >
                    提前 0.1 秒
                  </button>
                  <button onClick={() => setLyricOffset(0)}>重置</button>
                  <button
                    onClick={() =>
                      setLyricOffset((track.lyricOffsetMs || 0) + 100)
                    }
                  >
                    延后 0.1 秒
                  </button>
                </div>
              </div>
            )}
            {!mobile && <details className="lyric-advanced"><summary>高级校准</summary>
              <Suspense fallback={null}><LocalAlignment key={track.id} track={track} src={alignmentSrc} onApply={applyAlignment} backup={alignmentBackup} onMusic={()=>alignmentAudioRef.current?.click()} /></Suspense>
            </details>}
            </details>}
          </>
        )}
        {tab === "music" && (
          <>
            <label className="desktop-import">＋　导入本地音乐
              <input type="file" multiple accept=".mp3,.flac,.m4a,.wav,.ogg,.opus,.aac,.lrc,.txt" className="file-input" aria-label="选择本地音乐文件" onChange={importFiles}/>
            </label>
            {mobile ? <div className="mobile-files">
              <WebAccounts connection={webAccounts} onSelect={onWebSong}/>
              <p>音乐保存在本机，可同时选择同名 LRC 歌词</p>
              {!(window.navigator.standalone || matchMedia('(display-mode: standalone)').matches) && <p>添加到主屏幕后再导入，方便离线收听</p>}
            </div> : <>
            <WebAccounts connection={webAccounts} onSelect={onWebSong}/>
            {!webAccounts.local && neteaseConnection.account?.available && <details className="settings-section" open>
              <summary>连接网易云</summary>
              <NeteaseAccount connection={neteaseConnection} onImport={onNeteaseImport} onAccountChange={onNeteaseChange} onOfficialPlay={onOfficialNeteasePlay} importDraft={importDraft} openImportDraft={openImportDraft} importedSongs={importedSongs}/>
            </details>}
            <details className="settings-section">
              <summary>链接导入</summary>
              <CloudImport onImport={importRemote} onPlaylist={importPlaylist} active={open}
                songs={playlistTracks} onPlaySong={playPlaylistSong}/>
            </details>
            </>}
          </>
        )}
      </section>
      )}
    </>
  );
}
