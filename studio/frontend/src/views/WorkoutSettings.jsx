import { workoutControls } from '../lib/workout-controls.js'
import { useUI } from '../store/useUI.js'
import { effortOf, warmupEffortOn } from '../lib/history.js'
import NewExDefaultsSheet, { newExLine } from '../components/NewExDefaultsSheet.jsx'
import WarmupRampSheet, { rampLine } from '../components/WarmupRampSheet.jsx'
import { unlock, playOnSilentSupported, appleTouchDevice } from '../lib/sound.js'
import { restSoundOf } from '../lib/rest-sounds.js'
import { slotSound } from '../lib/user-sounds.js'
import { DeloadRows } from '../components/DeloadCard.jsx'
import { speak, speechSupported, voiceOpts } from '../lib/speech.js'
import { STYLE_COPY, cueStyleOf } from '../lib/voice-styles.js'
import { sampleCue } from '../lib/spoken-cues.js'
import { t } from '../lib/i18n.js'
import { MOBILE } from '../lib/mobile.js'
import Icon from '../components/Icon.jsx'
import { AnimationQualityRow } from '../components/Animations.jsx'
import { warmupAutoOf } from '../lib/warmup-ramp.js'
import { Section, Row, SelectRow, Switch, Segmented } from '../components/ui.jsx'
import { liveOff } from '../lib/live-activity.js'
import ForgottenRows from '../components/ForgottenRows.jsx'
import { POLICIES_FOR, POLICY_NAME, POLICY_DESC, profileRule } from '../lib/progression.js'
import { platformNow } from '../lib/platform-now.js'
import { setOrientation } from '../lib/orientation.js'
import { REST_SOUND_LABEL, restSoundSheet, effortHelpSheet } from './SettingsCards.jsx'

function workoutSettingsPages({ nav, S, update, wakeOK, orient, setOrient, android, canVibrate, on, layout, open, restRow, restPauseRow, warmupRestRow, nextRestRow }) {
  return {
    workout: () => <>
      {/* Warm-ups that build themselves from the work weight (#156, lib/warmup-ramp.js). Off by
          default, so nothing changes until someone asks; an exercise can still pick Auto, its own
          rows or none in its settings, and one with its own number of ramp sets keeps them. */}
      {on('plates') && <Section title={t('Warm-ups')} footer={t('Built from your work weight and rounded to this gym’s plates and dumbbells. An exercise can pick its own in its settings.')}>
        <SelectRow icon="sunrise" iconTint="var(--orange)" title={t('Automatic warm-ups')}
          value={warmupAutoOf(S)} onChange={v => update(s => { s.warmupAuto = v })}
          options={[
            { value: 'off', label: t('Off'), subtitle: t('Only the warm-ups you plan yourself.') },
            { value: 'compounds', label: t('Compound lifts'), subtitle: t('Squats, presses, rows and friends get a ramp. Curls and raises start cold.') },
            { value: 'all', label: t('Every loaded lift'), subtitle: t('Heavy lifts get more rungs, light ones one or none.') },
          ]} />
      </Section>}
      <Section title={t('Rest')} footer={t('Each exercise can have its own rest too. Set it in the exercise settings of a routine.')}>
        {restRow}
        {warmupRestRow}
        {nextRestRow}
        {restPauseRow}
      </Section>
      <Section title={t('Logging')}>
        {/* Two names for the same judgement, so the column asks in the scale you already think in.
            The (i) sits before the control: you read it on the way to the choice, not after it. */}
        {on('effort') && <Row icon="gauge" iconTint="var(--purple)" title={t('Effort per set')}>
          <button className="helpbtn" aria-label={t('What are RIR and RPE?')} onClick={effortHelpSheet}><Icon name="info" /></button>
          <Segmented className="seg-inline"
            options={[{ value: 'none', label: t('Off') }, { value: 'rir', label: t('RIR') }, { value: 'rpe', label: t('RPE') }]}
            value={effortOf(S)} onChange={v => update(s => { s.effort = v; delete s.showRir })} />
        </Row>}
        {/* Off: warm-up rows lose their effort cell, in every layout and Focus (#1374). */}
        {effortOf(S) !== 'none' && <Row icon="sunrise" iconTint="var(--orange)" title={t('Rate warm-ups too')}
          subtitle={t('Off keeps RIR or RPE for the sets that count.')}>
          <Switch aria-label={t('Rate warm-ups too')} checked={warmupEffortOn(S)} onChange={v => update(s => { s.warmupEffort = v })} />
        </Row>}
        {/* The line under each exercise that the rows are held against (#173). Tapping the line in
            a workout switches it too; this is where the choice can be found without knowing that. */}
        <SelectRow icon="history" iconTint="var(--blue)" title={t('Shown under each exercise')}
          value={S.logRef === 'best' ? 'best' : 'last'} onChange={v => update(s => { s.logRef = v })}
          options={[
            { value: 'last', label: t('Last time'), subtitle: t('What you did the last time, in that routine.') },
            { value: 'best', label: t('Best set'), subtitle: t('Your heaviest set of the exercise, from any workout.') },
          ]} />
        {/* Each finished set against the same set last time (#907, lib/set-trend.js), in the
            workout and in History. On unless switched off. */}
        <Row icon="arrowUp" iconTint="var(--green)" title={t('Compare sets with last time')}
          subtitle={t('A small ↑, = or ↓ on each set you finish, in the workout and in History.')}>
          <Switch aria-label={t('Compare sets with last time')} checked={S.setTrend !== false} onChange={v => update(s => { s.setTrend = v })} />
        </Row>
        {/* Records on the set (lib/set-records.js): the trophy the moment a set beats a record, the
            same mark in History, and the quiet line before a set. All on unless switched off. */}
        <Row icon="trophy" iconTint="var(--yellow)" title={t('Record trophies')}
          subtitle={t('A trophy and a buzz the moment a set beats a record, and the same mark in History.')}>
          <Switch aria-label={t('Record trophies')} checked={S.liveRecords !== false} onChange={v => update(s => { s.liveRecords = v })} />
        </Row>
        {S.liveRecords !== false && <Row icon="bell" iconTint="var(--orange)" title={t('Cheer on a record')}
          subtitle={t('Two happy notes after the tick, when sounds are on.')}>
          <Switch aria-label={t('Cheer on a record')} checked={S.recordSound !== false} onChange={v => update(s => { s.recordSound = v })} />
        </Row>}
        <Row icon="target" iconTint="var(--blue)" title={t('How close to a record')}
          subtitle={t('Under the next set: its share of your best e1RM and the reps a record needs.')}>
          <Switch aria-label={t('How close to a record')} checked={S.recordHints !== false} onChange={v => update(s => { s.recordHints = v })} />
        </Row>
        {/* QOL Q10: 2 × 8 instead of 3 × 10 for everything you add (lib/history.js newExDefaultsOf). */}
        <Row icon="plus" iconTint="var(--green)" title={t('New exercises start with')} value={newExLine(S)} accessory="chevron"
          onClick={() => useUI.getState().openSheet(close => <NewExDefaultsSheet close={close} />)} />
        {/* #1423: one warm-up ramp of your own instead of the built-in one (lib/warmup-ramp.js rampOf). */}
        {on('plates') && <Row icon="sunrise" iconTint="var(--orange)" title={t('Your warm-up ramp')} value={rampLine(S)} accessory="chevron"
          onClick={() => useUI.getState().openSheet(close => <WarmupRampSheet close={close} />)} />}
        {/* One exercise at a time (cards with Prev/Next), the whole session stacked as a
            scrollable list, or that list stripped to just names and set rows (compact). Legacy or
            unknown values read as cards. The workout's ⋯ menu can override it for one session. */}
        <Row icon="layout" iconTint="var(--blue)" title={t('Layout')}>
          <Segmented className="seg-inline"
            options={[{ value: 'cards', label: t('Cards') }, { value: 'list', label: t('List') }, { value: 'compact', label: t('Compact') }, { value: 'focus', label: t('Focus') }]}
            value={layout} onChange={v => update(s => { s.workoutView = v })} />
        </Row>
        {/* The saved side of the Layout menu's "Collapse completed exercises" (#241): on here, every
            session starts with it, and the menu still flips it for one session. Setting it here
            also drops a running session's own choice, so the switch does what it says right away. */}
        <Row icon="minimize" iconTint="var(--teal)" title={t('Collapse completed exercises')}
          subtitle={t('In List and Compact, a finished exercise folds into one line.')}>
          <Switch aria-label={t('Collapse completed exercises')} checked={!!S.collapseCompleted}
            onChange={v => update(s => { s.collapseCompleted = v; if (s.active) delete s.active.collapseCompleted })} />
        </Row>
        {/* Its counterpart for Cards and Focus (#523): Prev, Next and the swipe jump over an
            exercise whose every set is done. */}
        <Row icon="skipForward" iconTint="var(--teal)" title={t('Skip completed exercises')}
          subtitle={t('In Cards and Focus, Prev and Next hop over a finished exercise.')}>
          <Switch aria-label={t('Skip completed exercises')} checked={S.skipCompleted === true}
            onChange={v => update(s => { if (v) s.skipCompleted = true; else delete s.skipCompleted })} />
        </Row>
        {/* #1017: what a timed exercise already does (#532), for every exercise: once the rest
            after its last set runs out, the next exercise comes up without a tap. On unless
            switched off (#1149): lifters expect the app to move on by itself. */}
        <Row icon="chevronRight" iconTint="var(--teal)" title={t('Next exercise when the rest ends')}
          subtitle={t('In Cards and Focus, the next exercise comes up by itself once the rest after the last set runs out. Hands stay on the chalk.')}>
          <Switch aria-label={t('Next exercise when the rest ends')} checked={S.autoNextExercise !== false}
            onChange={v => update(s => { if (v) delete s.autoNextExercise; else s.autoNextExercise = false })} />
        </Row>
      </Section>
      <Section title={t('Before and during')}>
        {/* Start opens the picker unless the user explicitly chooses today's plan. */}
        <Row icon="play" iconTint="var(--green)" title={t('Start button')}
          subtitle={t('A long press on Start always lets you pick.')}>
          <Segmented className="seg-inline"
            options={[{ value: 'today', label: t('Today’s plan') }, { value: 'ask', label: t('Let me pick') }]}
            value={S.startPick === 'today' ? 'today' : 'ask'} onChange={v => update(s => { s.startPick = v })} />
        </Row>
        {/* #976: a planned session opens on what it holds, with Start at its foot. */}
        <Row icon="list" iconTint="var(--blue)" title={t('Preview before starting')}
          subtitle={t('See the exercises and weights first, then tap Start.')}>
          <Switch aria-label={t('Preview before starting')} checked={S.previewStart !== false}
            onChange={v => update(s => { s.previewStart = v })} />
        </Row>
        {/* The quick weigh-in that opens on Start (sheets.jsx startFlow, issue #137); off skips
            straight to the session. Home and Stats still log weight by hand. */}
        {on('body') && <Row icon="scale" iconTint="var(--green)" title={t('Weigh in before workouts')}
          subtitle={t('Asks for your body weight when a workout starts. Off starts the session straight away.')}>
          <Switch checked={S.weighIn !== false} onChange={v => update(s => { s.weighIn = v })} />
        </Row>}
        {/* The daily-form check-in (v1.4.5, lib/daily-form.js): asked once on its own, then this. */}
        {on('health') && <Row icon="moon" iconTint="var(--indigo)" title={t('Daily check-in')}
          subtitle={t('Sleep, energy, soreness and stress in four taps before you train. On a rough day it offers to go lighter.')}>
          <Switch aria-label={t('Daily check-in')} checked={S.dailyForm === true} onChange={v => update(s => { s.dailyForm = v })} />
        </Row>}
        {/* #1535: a workout started on the Apple Watch or Wear OS watch asks a short check-in first.
            On by default once the check-in is (lib/daily-form.js watchCheckinOn). */}
        {on('health') && MOBILE && S.dailyForm === true && <Row icon="watch" iconTint="var(--indigo)" title={t('Ask on the watch too')}
          subtitle={t('Starting from your wrist? Three quick taps there first, once a day.')}>
          <Switch aria-label={t('Ask on the watch too')} checked={S.dailyFormWatch !== false}
            onChange={v => update(s => { if (v) delete s.dailyFormWatch; else s.dailyFormWatch = false })} />
        </Row>}
        {(wakeOK || !MOBILE) && (
          <Row icon="phoneScreen" iconTint="var(--yellow)" title={t('Keep screen awake')}
            subtitle={wakeOK ? t('The screen stays on while a workout is running, so you don’t have to unlock your phone between sets.') : t('Not supported in this browser.')}>
            <Switch checked={wakeOK && S.keepAwake !== false} disabled={!wakeOK}
              onChange={v => update(s => { s.keepAwake = v })} />
          </Row>
        )}
        {/* Android (#821): Gruntz alone stays upright or sideways, the phone's auto-rotate untouched.
            This device's choice, never synced. */}
        {MOBILE && android && (
          <Row icon="phoneScreen" iconTint="var(--indigo)" title={t('Screen orientation')}
            subtitle={t('Only for Gruntz. Your phone’s auto-rotate stays as it is.')}>
            <Segmented className="seg-inline"
              options={[{ value: 'auto', label: t('Follow phone') }, { value: 'portrait', label: t('Portrait') }, { value: 'landscape', label: t('Landscape') }]}
              value={orient} onChange={v => { setOrient(v); setOrientation(v) }} />
          </Row>
        )}
        {/* 'full'/'mini' is also what the tap-toggle on the workout animation writes; 'off' hides
            workout media entirely (library, detail sheet and picker thumbs are unaffected).
            Legacy/unknown values read as 'full'. */}
        <Row icon="image" iconTint="var(--teal)" title={t('Exercise animations')}>
          <Segmented className="seg-inline"
            options={[{ value: 'full', label: t('Full') }, { value: 'mini', label: t('Small') }, { value: 'off', label: t('Hidden') }]}
            value={S.gifSize === 'mini' || S.gifSize === 'off' ? S.gifSize : 'full'}
            onChange={v => update(s => { s.gifSize = v })} />
        </Row>
        <AnimationQualityRow />
      </Section>
      {/* A workout left running (lib/forgotten-workout.js): the phone apps ask and end it, and tell the watches. */}
      {MOBILE && <ForgottenRows mobile />}
      <Section>
        {/* The running workout away from the app: Lock Screen, Dynamic Island, notification (components/LiveWidgetSettings.jsx). */}
        <Row icon="layout" iconTint="var(--green)" title={t('Live widget')} subtitle={MOBILE && platformNow() === 'android' ? t('Notification') : t('Lock Screen, Dynamic Island, notification')}
          value={MOBILE && liveOff() ? t('Off') : undefined} accessory="chevron" onClick={() => open('live')} />
        <Row icon="wrench" iconTint="var(--grey)" title={t('Fine-tuning')} subtitle={t('Buttons, timed sets')} accessory="chevron" onClick={() => open('advanced')} />
      </Section>
    </>,

    advanced: () => {
      // S.wc overlays DEF.wc, so a profile from before these switches existed reads as the lean default.
      const wc = workoutControls(S)
      const setWc = (k, v) => update(s => { s.wc = { ...workoutControls(s), [k]: v } })
      return <>
        <Section title={t('Sessions and timed sets')}>
          {/* The rule of every reps exercise whose routine sets none (lib/progression.js
              profileRule). Absent reads as linear, the way the app always behaved. A routine's or
              an exercise's own rule still wins. */}
          <SelectRow icon="chartLine" iconTint="var(--blue)" title={t('Default progression')}
            value={profileRule(S)} onChange={v => update(s => { s.progDefault = v })}
            options={POLICIES_FOR.reps.map(p => ({ value: p, label: t(POLICY_NAME[p]), subtitle: t(POLICY_DESC[p]) }))} />
          {/* A deload week every N weeks without a programme, and the suggestion (lib/deload-cycle.js). */}
          <DeloadRows />
          {/* Whose reps a planned session opens with (lib/session-start.js). The plan's by default:
              the routine is what you said you would do, and history and progression decide the
              weight. The other choice is the old behaviour, reps carried over from last time, and
              the weight too for an exercise with progression off. Absent (an older profile) reads
              as the plan. */}
          <SelectRow icon="clipboard" iconTint="var(--green)" title={t('Planned sessions start from')}
            value={S.startFrom === 'last' ? 'last' : 'plan'} onChange={v => update(s => { s.startFrom = v })}
            options={[
              { value: 'plan', label: t('Your plan'), subtitle: t('The routine’s sets and reps. Your history decides the weight.') },
              { value: 'last', label: t('Your last session'), subtitle: t('The reps you logged last time in that routine, carried over, and any warm-ups you set up yourself. With progression off, the weight too.') },
            ]} />
          {/* Where "last time" is read from (lib/history.js lastAcrossRoutines, #770): the routine's
              own last session by default (#216), so a heavy and a light day keep their numbers.
              'any' reads the exercise's newest session wherever it was. Absent reads as the routine. */}
          <SelectRow icon="history" iconTint="var(--indigo)" title={t('Last time means')}
            value={S.lastFrom === 'any' ? 'any' : 'routine'} onChange={v => update(s => { s.lastFrom = v })}
            options={[
              { value: 'routine', label: t('This routine'), subtitle: t('Your last session of the exercise in the same routine. Heavy day and light day stay apart.') },
              { value: 'any', label: t('Any workout'), subtitle: t('The last time you did the exercise, whichever routine it was in.') },
            ]} />
          <Row icon="stopwatch" iconTint="var(--orange)" title={t('Keep timing after target')}
            subtitle={t('Timed sets continue up to 15 extra minutes. Tap Done to log the actual duration.')}>
            <Switch aria-label={t('Keep timing after target')} checked={!!S.timedSetOvertime}
              onChange={v => update(s => { s.timedSetOvertime = v })} />
          </Row>
          {/* Timed holds that run themselves (lib/auto-holds.js): rest over, 3-2-1, the hold, its
              rest, and round again. Off by default; an exercise can say otherwise in its settings. */}
          <Row icon="timer" iconTint="var(--teal)" title={t('Timed holds start by themselves')}
            subtitle={t('When the rest ends: 3, 2, 1 and the hold starts. Pause, restart or stop it any time.')}>
            <Switch aria-label={t('Timed holds start by themselves')} checked={S.autoHolds === true}
              onChange={v => update(s => { s.autoHolds = v })} />
          </Row>
        </Section>
        {/* The lean workout screen keeps the sets and one "more" button per exercise; each switch
            brings one of the old always-visible button groups back for people who liked them. */}
        <Section title={t('Buttons on the workout screen')} footer={t('Everything hidden here stays one tap away: the ⋯ button of an exercise and the number of a set.')}>
          <Row icon="plusCircle" iconTint="var(--green)" title={t('Weight and reps buttons')} subtitle={t('Off: tap the number and type it')}>
            <Switch checked={wc.steppers} onChange={v => setWc('steppers', v)} />
          </Row>
          <Row icon="bolt" iconTint="var(--orange)" title={t('Drop and burst shortcuts on every set')}>
            <Switch checked={wc.setShortcuts} onChange={v => setWc('setShortcuts', v)} />
          </Row>
          {/* Swipe actions (v1.3.11): not a button, but the same question of what a set row does. The
              one switch covers Plan's lists too; the stored key keeps its old name, swipeSets. */}
          <Row icon="swap" iconTint="var(--indigo)" title={t('Swipe actions')} subtitle={t('Sets, routines and the loop: left removes, right copies')}>
            <Switch aria-label={t('Swipe actions')} checked={wc.swipeSets} onChange={v => setWc('swipeSets', v)} />
          </Row>
          {/* The chip row at the top of a workout (#323): not a button row, but the same question of
              what the workout screen shows. On by default, it is about one line tall. */}
          <Row icon="more" iconTint="var(--mint)" title={t('Exercise chips at the top')} subtitle={t('A numbered dot per exercise, filled as you go. Tap one to jump there.')}>
            <Switch aria-label={t('Exercise chips at the top')} checked={wc.exerciseChips} onChange={v => setWc('exerciseChips', v)} />
          </Row>
          {/* The live session's body (#670): at the end of the chip row, or in the header without it. */}
          <Row icon="figureStrength" iconTint="var(--orange)" title={t('Muscle map at the top')} subtitle={t('A tiny body that lights up as you tick sets. Tap it for the details.')}>
            <Switch aria-label={t('Muscle map at the top')} checked={wc.muscleMap} onChange={v => setWc('muscleMap', v)} />
          </Row>
          <Row icon="link" iconTint="var(--blue)" title={t('Superset buttons in the exercise header')}>
            <Switch checked={wc.pairButtons} onChange={v => setWc('pairButtons', v)} />
          </Row>
          <Row icon="swap" iconTint="var(--teal)" title={t('Move, swap and remove buttons below the exercise')}>
            <Switch checked={wc.exerciseButtons} onChange={v => setWc('exerciseButtons', v)} />
          </Row>
        </Section>
      </>
    },

    alerts: () => {
      const iPhone = appleTouchDevice()
      return <>
        <Section title={t('When a rest ends')}>
          <Row icon="speaker" iconTint="var(--pink)" title={t('Play a sound')}>
            {/* Turning the sound on is a tap: unlock the audio context now so a timer that ends
                before the next set check can already sound (iOS, #152). */}
            <Switch checked={!!S.sound} onChange={v => { if (v) unlock(true); update(s => { s.sound = v }) }} />
          </Row>
          {/* The chime that replaced the original three beeps (Discord: "too quiet under music")
              is not an improvement for everyone: louder is a cost with headphones or in a quiet
              room, and some want a sound that feels like theirs (#306). The chime by default; the
              sheet plays each one as you tap it (restSoundSheet). */}
          {S.sound && <Row icon="speaker" iconTint="var(--pink)" title={t('Sound')} value={slotSound(S, 'rest')?.name || t(REST_SOUND_LABEL[restSoundOf(S)])}
            accessory="chevron" onClick={restSoundSheet} />}
          {/* iOS only (WebKit's audio-session API, iOS 17+): with it off the ring/silent switch
              mutes the timer. On, in Safari the phone treats the timer like a music player
              (exclusive, and the music app is not told it may resume), so it is a choice, off by
              default. In the iPhone app only the native end tone rings through, and music keeps
              playing (lib/sound.js setPlayOnSilent). */}
          {S.sound && playOnSilentSupported() && (
            <Row icon="speaker" iconTint="var(--orange)" title={t('Play even on silent')}
              subtitle={<>{MOBILE ? t('The end of a rest rings through silent. Music turns down for it and keeps playing.') : t('Music playing on this phone stops during a workout and does not resume by itself.')}<br />{t('iPhone only')}</>}>
              <Switch checked={!!S.soundOnSilent} onChange={v => update(s => { s.soundOnSilent = v })} />
            </Row>
          )}
        </Section>
        {/* The buzz at the end of a rest or a hold and on a set tick, on its own switch like the
            sound (Discord, asierlama). iOS has no navigator.vibrate: the row stays, greyed out,
            and says so, instead of an iPhone user looking for a setting that is not there. */}
        <Section footer={!canVibrate && iPhone ? t('iPhone doesn’t let Gruntz vibrate. A sound or a flash does the job.') : null}>
          <Row icon="vibrate" iconTint="var(--indigo)" title={t('Vibrate')} className={canVibrate ? '' : 'dis'}
            subtitle={canVibrate ? null : iPhone ? t('Not on iPhone') : t('Not supported in this browser.')}>
            <Switch checked={canVibrate && S.vibrate !== false} disabled={!canVibrate} onChange={v => update(s => { s.vibrate = v })} />
          </Row>
          {/* Android app only (#375), and only shown there, so it needs no "Android app only" hint: silent mode mutes the ordinary buzz and the notification's,
              so the end of a rest or a hold can buzz as an alarm instead. Opt-in, like the iOS row
              above: an alarm-class buzz is the most insistent thing an app can do on some phones. */}
          {MOBILE && android && canVibrate && S.vibrate !== false && (
            <Row icon="vibrate" iconTint="var(--indigo)" title={t('Vibrate on silent too')}
              subtitle={t('The end of a rest or a hold buzzes like an alarm, even in silent mode.')}>
              <Switch checked={!!S.vibrateOnSilent} onChange={v => update(s => { s.vibrateOnSilent = v })} />
            </Row>
          )}
          <Row icon="sun" iconTint="var(--yellow)" title={t('Flash the screen')}>
            <Switch checked={!!S.timerFlash} onChange={v => update(s => { s.timerFlash = v })} />
          </Row>
          {/* Android app (#1475): the end of a rest wakes a locked phone. On, as it always was;
              off for a phone in a pocket that should stay dark through a long workout. */}
          {MOBILE && android && <Row icon="phoneScreen" iconTint="var(--yellow)" title={t('Light up the screen at rest end')}
            subtitle={t('Off keeps a locked phone dark. The buzz and the sound still come.')}>
            <Switch aria-label={t('Light up the screen at rest end')} checked={S.restLightScreen !== false} onChange={v => update(s => { s.restLightScreen = v })} />
          </Row>}
        </Section>
        {/* Spoken cues (lib/spoken-cues.js): the next set as a rest starts, the first set when a
            workout begins and each superset member the focus moves to without a rest (#1210),
            "10 seconds", "Rest is over" and the count of a hold, in the app's language. The
            phone's own voice in the apps (music ducks and comes back), the browser's elsewhere.
            Off by default. */}
        {/* No group title: it only repeated the switch's own "Spoken cues" (1.4.5 features pass). */}
        <Section footer={speechSupported() ? t('Only while the app is on screen. Music turns down for a moment, it never stops.') : t('This browser can’t speak. Try another one.')}>
          <Row icon="chat" iconTint="var(--teal)" title={t('Spoken cues')} className={speechSupported() ? '' : 'dis'}
            subtitle={t('Says your next set, “10 seconds” and “Rest is over”, and counts holds down.')}>
            <Switch aria-label={t('Spoken cues')} checked={S.spokenCues === true} disabled={!speechSupported()}
              onChange={v => { update(s => { s.spokenCues = v }); if (v) speak(sampleCue(S.unit), voiceOpts(S)) }} />
          </Row>
          {/* Settings → Timer alerts → Voice (components/VoiceSettings.jsx, v1.4.5): the voice,
              speed and pitch, a style, and lines and clips of your own per moment. */}
          {S.spokenCues === true && <Row icon="chat" iconTint="var(--teal)" title={t('Voice')} value={t(STYLE_COPY[cueStyleOf(S)][0])} accessory="chevron" onClick={() => nav('/settings/voice')} />}
        </Section>
      </>
    }
  }
}

export { workoutSettingsPages }
