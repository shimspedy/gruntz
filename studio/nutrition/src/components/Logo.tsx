export function Mark({size = 40, rounded = true}: {size?: number; rounded?: boolean}) {
  return <img width={size} height={size} alt="Gruntz Nutrition" src="/gruntz-nutrition.png" style={{borderRadius: rounded ? '22%' : 0}}/>
}
