export function BrandMark({ height=24, className, style }) {
  return <img src="./gruntz-mark.png" width={height} height={height} aria-hidden="true" alt="" className={('gruntz-brand-mark '+(className || '')).trim()} style={{objectFit:'contain',flex:'none',...style}} />
}
export default function BrandLogo({ size=34, as:Tag='span', className='', style }) {
  return <Tag className={('brand-lockup '+className).trim()} dir="ltr" style={{fontSize:size,...style}}><BrandMark height={size*1.08}/><span>Gruntz</span></Tag>
}
