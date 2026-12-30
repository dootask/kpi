import type { Locale } from '@/lib/i18n'
import type { OptionDraft, PollTemplate } from '@/lib/types'

interface BuiltinTemplateEn {
  name: string
  description: string
  slotDescriptions?: Array<string>
  options?: Array<{ label: string; description: string }>
}

const BUILTIN_TEMPLATES_EN: Record<string, BuiltinTemplateEn> = {
  tpl_builtin_weekly_schedule: {
    name: 'Weekly Sync Schedule',
    description:
      '5 preset slots across the next 3 days to quickly find the best team meeting time.',
    slotDescriptions: [
      'Online Meeting Room',
      'Meeting Room A',
      'Meeting Room A',
      'Hybrid (Room + Online)',
      'Online Meeting Room',
    ],
  },
  tpl_builtin_team_dinner: {
    name: 'Team Dinner Picker',
    description:
      'Pick 1 to 3 favorite dining options—participants can also suggest new spots on the fly.',
    options: [
      {
        label: 'Beef Hotpot',
        description: 'Fresh broth and shared table, great for groups',
      },
      {
        label: 'Sichuan & Hunan Bistro',
        description: 'Bold flavors and lively group dishes',
      },
      {
        label: 'Charcoal BBQ / Japanese Izakaya',
        description: 'Relaxed vibe, ideal for celebrations',
      },
      {
        label: 'Cantonese Dim Sum / Jiangnan Kitchen',
        description: 'Crowd-pleasing menu in a quieter setting',
      },
    ],
  },
  tpl_builtin_outing_ranked: {
    name: 'Team Offsite Ranking',
    description:
      'Rank offsite proposals by preference; Borda count scoring selects the fairest winner.',
    options: [
      {
        label: 'Mountain Glamping & Light Hike',
        description: 'Scenic nature, BBQ, and evening board games',
      },
      {
        label: 'Two-Day Hot Spring Resort',
        description: 'Relaxing wellness retreat with flexible pace',
      },
      {
        label: 'City Food Tour + Escape Room',
        description: 'Same-day local trip with zero long commute',
      },
      {
        label: 'Coastal / Lakeside Cycling & Sailing',
        description: 'Outdoor adventure and team bonding',
      },
    ],
  },
  tpl_builtin_anon_survey: {
    name: 'Anonymous Pulse Survey',
    description:
      'Strictly anonymous with results revealed after closing for candid team feedback.',
    options: [
      {
        label: 'Very Satisfied (5/5)',
        description: 'Exceeded expectations—keep doing this',
      },
      {
        label: 'Satisfied (4/5)',
        description: 'Smooth overall with minor room to polish',
      },
      {
        label: 'Neutral (3/5)',
        description: 'Met basics but noticeable improvements needed',
      },
      {
        label: 'Dissatisfied (2/5)',
        description: 'Clear friction points that should be addressed',
      },
      {
        label: 'Very Dissatisfied (1/5)',
        description: 'Needs immediate retrospective and changes',
      },
    ],
  },
  tpl_builtin_techtalk_topics: {
    name: 'Tech Talk Topic Nominations',
    description:
      'Vote for 1 to 3 topics for the next internal tech sharing session and suggest new ideas.',
    options: [
      {
        label: 'AI Tooling & Engineering Productivity',
        description: 'Code review workflows, test automation, and knowledge sharing',
      },
      {
        label: 'High-Availability & Performance Deep Dive',
        description: 'Real-world incident reviews and benchmark analysis',
      },
      {
        label: 'Modern Web UX & Accessibility Craft',
        description: 'Motion polish, dark/light tokens, and responsive patterns',
      },
      {
        label: 'Agile Delivery & Collaboration Practices',
        description: 'Scoping, cadence control, and effective retrospectives',
      },
    ],
  },
}

/**
 * Localize built-in templates for the active UI locale while preserving dynamic schedule dates.
 * Custom user-created templates (`builtin === false`) are returned untouched.
 */
export function localizeBuiltinTemplate(
  tpl: PollTemplate,
  locale: Locale,
): PollTemplate {
  if (!tpl.builtin || locale === 'zh') return tpl
  const enDef = BUILTIN_TEMPLATES_EN[tpl.id]
  if (!enDef) return tpl

  let nextOptions: Array<OptionDraft> = tpl.options
  if (tpl.pollType === 'schedule' && enDef.slotDescriptions) {
    nextOptions = tpl.options.map((opt, idx) => ({
      ...opt,
      description: enDef.slotDescriptions?.[idx] ?? opt.description,
    }))
  } else if (enDef.options) {
    nextOptions = enDef.options.map((opt) => ({
      label: opt.label,
      description: opt.description,
      slotDate: '',
      startTime: '',
      endTime: '',
    }))
  }

  return {
    ...tpl,
    name: enDef.name,
    description: enDef.description,
    options: nextOptions,
  }
}
