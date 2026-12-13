'use client'

import React from 'react'
import {
  AlertOctagon,
  CheckCircle2,
  Flag,
  HelpCircle,
  Loader2,
  MapPin,
  School,
  ShieldCheck,
} from 'lucide-react'

export type HeroVariant =
  | 'loading'
  | 'enroute'
  | 'arrived'
  | 'onduty'
  | 'finished'
  | 'noupdate'
  | 'needshelp'
  | 'noschool'

interface HeroStatusCardProps {
  variant: HeroVariant
  /** One plain sentence under the title. Never repeats the school name. */
  sentence?: string | null
  chips?: string[]
}

const ICONS: Record<HeroVariant, React.ReactNode> = {
  loading: <Loader2 className="size-6 animate-spin" aria-hidden="true" />,
  enroute: <MapPin className="size-6" aria-hidden="true" />,
  arrived: <CheckCircle2 className="size-6" aria-hidden="true" />,
  onduty: <ShieldCheck className="size-6" aria-hidden="true" />,
  finished: <Flag className="size-6" aria-hidden="true" />,
  noupdate: <HelpCircle className="size-6" aria-hidden="true" />,
  needshelp: <AlertOctagon className="size-6" aria-hidden="true" />,
  noschool: <School className="size-6" aria-hidden="true" />,
}

const TITLES: Record<HeroVariant, string> = {
  loading: 'Loading your day…',
  enroute: 'On the way',
  arrived: "You've arrived",
  onduty: 'On duty',
  finished: "You're done",
  noupdate: 'No update yet',
  needshelp: 'Help is on the way',
  noschool: 'No school chosen yet',
}

const THEMES: Record<HeroVariant, { wrap: string; icon: string; title: string }> = {
  loading: {
    wrap: 'border-[#1E273E] bg-[#0D1019]',
    icon: 'bg-sky-500/15 border-sky-500/30 text-sky-300',
    title: 'text-sky-300',
  },
  enroute: {
    wrap: 'border-[#26345E] bg-[#0D1322]',
    icon: 'bg-[#1E2B7B]/50 border-[#3B57F0]/40 text-sky-300',
    title: 'text-sky-200',
  },
  arrived: {
    wrap: 'border-emerald-700/50 bg-[#0A1A12]',
    icon: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300',
    title: 'text-emerald-300',
  },
  onduty: {
    wrap: 'border-emerald-700/50 bg-[#0A1A12]',
    icon: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300',
    title: 'text-emerald-300',
  },
  finished: {
    wrap: 'border-[#1E273E] bg-[#0D1019]',
    icon: 'bg-slate-500/15 border-slate-500/30 text-slate-300',
    title: 'text-slate-200',
  },
  noupdate: {
    wrap: 'border-[#1E273E] bg-[#0D1019]',
    icon: 'bg-slate-500/15 border-slate-500/30 text-slate-300',
    title: 'text-slate-200',
  },
  needshelp: {
    wrap: 'border-rose-600/60 bg-[#1A0508]',
    icon: 'bg-rose-500/20 border-rose-500/50 text-rose-300',
    title: 'text-rose-300',
  },
  noschool: {
    wrap: 'border-[#1E273E] bg-[#0D1019]',
    icon: 'bg-slate-500/15 border-slate-500/30 text-slate-300',
    title: 'text-slate-100',
  },
}

/**
 * Hero status card — the first thing on the home screen. Large title, one
 * sentence, small chips. The school name deliberately does NOT appear here;
 * it lives once, in the Today card below.
 */
export function HeroStatusCard({ variant, sentence, chips = [] }: HeroStatusCardProps) {
  const theme = THEMES[variant]
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={TITLES[variant]}
      className={`w-full rounded-2xl border p-4 font-sans ${theme.wrap}`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`flex size-12 shrink-0 items-center justify-center rounded-full border ${theme.icon}`}
        >
          {ICONS[variant]}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={`text-xl font-bold leading-tight ${theme.title}`}>{TITLES[variant]}</h2>
          {sentence && (
            <p className="mt-1 text-base leading-relaxed text-slate-300">{sentence}</p>
          )}
          {chips.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {chips.map((chip, i) => (
                <span
                  key={`${chip}-${i}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm font-medium ${
                    i === 0 && (variant === 'onduty' || variant === 'arrived')
                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#26304D] bg-[#131823] text-slate-300'
                  }`}
                >
                  {chip}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
