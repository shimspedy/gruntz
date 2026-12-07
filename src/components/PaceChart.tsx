import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import type { TestEventDefinition } from '../data/militaryTests';
import { formatEventValue } from '../features/shareCards';
import { paceGeometry, type EventPace } from '../features/testPace';
import { Text } from '../ui/Text';
import { color, space } from '../ui/tokens';

const HEIGHT = 56;

/**
 * An event's logged results against the straight line to its target on test day.
 * Dashed is the line needed, solid is what was logged. Sized from its own layout, so it
 * follows the window as it resizes.
 */
export function PaceChart({ pace, event }: { pace: EventPace; event: Pick<TestEventDefinition, 'direction' | 'unit' | 'shortName'> }) {
  const [width, setWidth] = useState(0);
  const g = width > 0 ? paceGeometry(pace, event.direction, width, HEIGHT) : null;
  const value = (n: number) => formatEventValue(n, event.unit);
  const summary = pace.onPace
    ? `On pace for test day. The line to ${value(pace.target)} needs ${value(pace.requiredNow)} today; you have ${value(pace.current)}`
    : `Behind the line to ${value(pace.target)}. It needs ${value(pace.requiredNow)} today; you have ${value(pace.current)}`;
  const projection = `At your rate so far: ${value(pace.projected)} on test day${pace.reachesTarget ? ', at or past your target' : ''}`;
  return (
    <View style={{ marginTop: space.sm }} accessible accessibilityLabel={`${event.shortName} pace. ${summary}. ${projection}. ${pace.daysLeft} days left.`}>
      <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} style={{ height: HEIGHT }}>
        {g ? (
          <Svg width={width} height={HEIGHT}>
            <Line x1={g.required.x1} y1={g.required.y1} x2={g.required.x2} y2={g.required.y2} stroke={color.lineStrong} strokeWidth={1.5} strokeDasharray="4 4" />
            <Polyline points={g.actual} fill="none" stroke={color.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <Circle cx={g.dot.x} cy={g.dot.y} r={3.5} fill={color.accent} />
            <Circle cx={g.required.x2} cy={g.required.y2} r={3} fill={color.surface} stroke={color.textSecondary} strokeWidth={1.5} />
          </Svg>
        ) : null}
      </View>
      <Text variant="subhead" tone={pace.onPace ? 'accent' : 'secondary'} tabular style={{ marginTop: space.xs }}>
        {pace.onPace ? 'On pace for test day' : `Behind pace: the line needs ${value(pace.requiredNow)} today`}
      </Text>
      <Text variant="caption" tone="tertiary" tabular style={{ marginTop: 3 }}>
        {projection} · {pace.daysLeft} {pace.daysLeft === 1 ? 'day' : 'days'} left
      </Text>
    </View>
  );
}
