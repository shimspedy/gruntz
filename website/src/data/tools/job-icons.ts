/**
 * A plain line icon (Lucide names) for a job, picked from its field and title. The official
 * branch emblems are protected, so job tickets use these. The first match wins, so the
 * most specific rules come first.
 */
const RULES: [RegExp, string][] = [
  [/linguist|language|translat/i, 'Languages'],
  [/music|\bband/i, 'Music'],
  [/chaplain|religious/i, 'BookOpen'],
  [/legal|\blaw\b|judge|paralegal/i, 'Scale'],
  [/dental|dentist|medic|nurs|health|surg|physician|veterinar|pharma|hospital|optomet|therap|preventive|laborator|psycholog/i, 'HeartPulse'],
  [/space|satellite|astronaut|orbit/i, 'Satellite'],
  [/weather|meteorolog|oceanograph|METOC/i, 'CloudSun'],
  [/cyber|software|data|network|artificial intelligence|robotic|computer/i, 'Cpu'],
  [/intelligence|reconnaissance|cryptolog|signals|psychological|information operations/i, 'Radar'],
  [/police|security|investigat|corrections|law enforcement/i, 'ShieldCheck'],
  [/explosive|ammunition|ordnance|EOD|munitions/i, 'Bomb'],
  [/artillery|missile|fires|weapons/i, 'Target'],
  [/CBRN|chemical|nuclear|radiological/i, 'Radiation'],
  [/divi(?:ng|er)|submarine|surface|boatswain|naval|seaman|cutter|afloat|boat|amphib/i, 'Anchor'],
  [/pilot|aviat|aircraft|avionics|flight|airfield|\bair\b|helicopter|airborne|aerospace/i, 'Plane'],
  [/communicat|signal|radio|electronic|spectrum/i, 'RadioTower'],
  [/photo|camera|visual|public affairs|media|COMMSTRAT|COMCAM/i, 'Camera'],
  [/food|culinary|cook/i, 'Utensils'],
  [/financ|comptroller|pay\b|account|contract|acquisition/i, 'Landmark'],
  [/supply|logistic|quartermaster|warehouse|distribution|material/i, 'Package'],
  [/transport|motor|vehicle|driver|mobility|tank|armor/i, 'Truck'],
  [/construct|engineer|seabee|utilit|carpent|plumb|electric/i, 'HardHat'],
  [/mechanic|maintenance|repair|machin/i, 'Wrench'],
  [/instruct|training|faculty|professor|drill/i, 'GraduationCap'],
  [/infantry|rifle|special forces|special operations|special warfare|raider/i, 'Crosshair'],
  [/recruit|retention|manpower|personnel|admin|human resources|adjutant|yeoman/i, 'Users'],
];

export const jobIconName = (field: string, title: string): string =>
  (RULES.find(([re]) => re.test(title)) ?? RULES.find(([re]) => re.test(field)))?.[1] ?? 'Briefcase';
