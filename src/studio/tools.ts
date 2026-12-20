import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../types/navigation';
import { useUiStore } from '../store/useUiStore';
import { missionPreview } from './missionSchedule';

// The bundled UI can ask to open a specific tool. Route names, account details,
// permissions, membership checks and billing stay on the native side.
export function openTrainingTool(tool: unknown, navigation: NativeStackNavigationProp<RootStackParamList>) {
  if (!navigation.isFocused()) return false;
  switch (tool) {
    case 'missions': {
      const preview = missionPreview();
      if (!preview) return false;
      switch (preview.screen) {
        case 'WorkoutDetail':
          navigation.navigate('WorkoutDetail', { workoutId: preview.workoutId, dateKey: preview.dateKey });
          break;
        case 'LibraryPlanDay':
          navigation.navigate('LibraryPlanDay', { planId: preview.planId, dayId: preview.dayId });
          break;
        case 'LibraryPlanDetail':
          navigation.navigate('LibraryPlanDetail', { planId: preview.planId });
          break;
        case 'WeeklyDebrief': navigation.navigate('WeeklyDebrief'); break;
        case 'ProgramSelect': navigation.navigate('ProgramSelect'); break;
      }
      break;
    }
    case 'challenge':
    case 'readiness': {
      const ui = useUiStore.getState();
      if (ui.challengeOpen || ui.readinessOpen) return tool === 'challenge' ? ui.challengeOpen : ui.readinessOpen;
      if (tool === 'challenge') ui.setChallenge(true);
      else ui.setReadiness(true);
      break;
    }
    case 'profile': navigation.navigate('Tabs', { screen: 'Profile' }); break;
    case 'groups': navigation.navigate('LeaderTools'); break;
    case 'test': navigation.navigate('Tabs', { screen: 'Test' }); break;
    case 'track': navigation.navigate('RunTracker'); break;
    case 'programs': navigation.navigate('ProgramSelect'); break;
    case 'cards': navigation.navigate('CardLibrary'); break;
    case 'stats': navigation.navigate('Stats'); break;
    case 'activities': navigation.navigate('ActivityHistory'); break;
    case 'debrief': navigation.navigate('WeeklyDebrief'); break;
    case 'ranks': navigation.navigate('Ranks'); break;
    case 'settings': navigation.navigate('Settings'); break;
    case 'service': navigation.navigate('ServiceProfile'); break;
    case 'health': navigation.navigate('HealthSync'); break;
    default: return false;
  }
  return true;
}
