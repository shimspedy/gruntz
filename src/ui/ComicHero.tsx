import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { BURST, FIELD_DOTS, INNER_DOTS, halftone, type BurstLetter } from './comicBurstArt';
import { Text } from './Text';
import { color, font, radius } from './tokens';

const FIELD = halftone(FIELD_DOTS);
const INNER = halftone(INNER_DOTS);
const VIEW_BOX = `0 0 ${BURST.width} ${BURST.height}`;
const LETTERS = BURST.word as BurstLetter[];

/** The logo's three greys on black, with signal blue at the centre. */
const ink = { dots: '#242428', star: '#3A3A3F', line: '#D1D1D6', core: color.accent, coreDots: color.accentPressed, edge: '#05080F', low: '#A1A1A6', side: '#636368' } as const;

interface Box { width: number; height: number }

/** One layer of the burst. It lands once with a small overshoot, then holds still. */
function Layer({ box, at, delay, turn, children }: { box: Box; at: { x: number; y: number }; delay: number; turn: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    t.set(reduced ? 1 : withDelay(delay, withSpring(1, { duration: 460, dampingRatio: 0.55 })));
  }, [delay, reduced, t]);
  const scale = Math.min(box.width / BURST.width, box.height / BURST.height);
  const origin = [box.width / 2 + (at.x - BURST.width / 2) * scale, box.height / 2 + (at.y - BURST.height / 2) * scale, 0];
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, t.get() * 3),
    transform: [{ scale: 0.25 + 0.75 * t.get() }, { rotate: `${turn * (1 - t.get())}deg` }],
  }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: origin }, style]}>
      <Svg width={box.width} height={box.height} viewBox={VIEW_BOX}>{children}</Svg>
    </Animated.View>
  );
}

/** The comic burst at the top of the Pro screen. Decoration only: the title below it carries the meaning. */
export function ComicHero({ width }: { width: number }) {
  const box = { width, height: Math.round(Math.min(220, Math.max(160, width * 0.5))) };
  const centre = { x: BURST.cx, y: BURST.cy };
  return (
    <View style={[styles.hero, box]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <Svg style={StyleSheet.absoluteFill} width={box.width} height={box.height} viewBox={VIEW_BOX}>
        <Path d={FIELD} fill={ink.dots} />
      </Svg>
      <Layer box={box} at={centre} delay={0} turn={-14}>
        <Path d={BURST.outerLine} fill={ink.line} />
        <Path d={BURST.outer} fill={ink.star} />
      </Layer>
      <Layer box={box} at={centre} delay={60} turn={-14}>
        <Path d={BURST.innerLine} fill={ink.edge} />
        <Path d={BURST.inner} fill={ink.core} />
        <Path d={INNER} fill={ink.coreDots} />
      </Layer>
      {LETTERS.map((letter, i) => (
        <Layer key={letter.cx} box={box} at={{ x: letter.cx, y: letter.cy }} delay={160 + (LETTERS.length - 1 - i) * 70} turn={-10}>
          <Path d={letter.back + letter.face} fill={ink.edge} stroke={ink.edge} strokeWidth={5} strokeLinejoin="round" />
          <Path d={letter.back + letter.side} fill={ink.side} />
          <Path d={letter.low} fill={ink.low} />
          <Path d={letter.face} fill="#FFFFFF" />
        </Layer>
      ))}
      <View style={[styles.tag, { left: width / 2 - 158 }]}>
        <Text style={styles.tagText}>Gruntz</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { overflow: 'hidden', backgroundColor: color.bg },
  tag: { position: 'absolute', top: 22, paddingHorizontal: 14, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: '#FFFFFF', transform: [{ rotate: '-8deg' }] },
  tagText: { fontFamily: font.bold, fontSize: 17, lineHeight: 22, color: '#000000' },
});
