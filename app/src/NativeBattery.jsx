export function NativeBattery(){
  return <span className="native-battery" role="img" aria-label="电量指示（界面示意）">
    <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
      <rect x=".5" y="1" width="20.5" height="10" rx="1.5" fill="#53575b" stroke="currentColor" strokeOpacity=".6"/>
      <path fill="currentColor" opacity=".7" d="M22 4h2v4h-2z"/>
      <path fill="#88bf32" d="M1.5 2h13v8h-13z"/>
      <path fill="white" opacity=".42" d="M1.5 2h18.5v3H1.5z"/>
    </svg>
  </span>
}
