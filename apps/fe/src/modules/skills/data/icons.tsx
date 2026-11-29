import { AtSignIcon, BanknoteIcon, CalendarX2Icon, ChartPieIcon, ClipboardCheckIcon, CoinsIcon, EyeOffIcon, FileLockIcon, GlobeLockIcon, HandshakeIcon, HeartPulseIcon, KeyRoundIcon, LandmarkIcon, MailWarningIcon, ReceiptIcon, ReceiptTextIcon, ReplyIcon, ScanSearchIcon, ShieldCheckIcon, SplitIcon, WaypointsIcon, CalendarDaysIcon, ClipboardListIcon, PlugIcon, RepeatIcon, SunriseIcon, WalletIcon, type LucideIcon } from "lucide-react"
import type { ComponentType } from "react"
import { GmailLogo, GoogleDocsLogo, GoogleSheetsLogo, NotionLogo, OutlookLogo, SlackLogo, ZoomLogo } from "@/components/elements/AppLogos"

/** Each skill's icon on its card and page. */
export const SKILL_ICON: Record<string, LucideIcon | ComponentType<{ className?: string }>> = {
  payments: WalletIcon,
  // The Gmail logo from the design, not a generic envelope (Ancung, 9 Nov).
  "email-triage": GmailLogo,
  "daily-planner": CalendarDaysIcon,
  "address-check": ScanSearchIcon,
  "http-request": PlugIcon,
  "email-address": AtSignIcon,
  "morning-briefing": SunriseIcon,
  subscriptions: RepeatIcon,
  "meeting-prep": ClipboardListIcon,
  // The skills for the five tracks (#194, #211).
  // The agent marketplace on Celo: hiring another agent for a job.
  "agent-market": HandshakeIcon,
  "paid-requests": GlobeLockIcon,
  "fx-corridors": BanknoteIcon,
  bridge: WaypointsIcon,
  credits: CoinsIcon,
  "split-bill": SplitIcon,
  "revenue-split": ChartPieIcon,
  invoice: ReceiptTextIcon,
  "treasury-report": LandmarkIcon,
  "recipient-guard": ShieldCheckIcon,
  "phishing-detector": MailWarningIcon,
  // The wallet session the owner granted with a passkey.
  "session-advisor": KeyRoundIcon,
  "spending-audit": ClipboardCheckIcon,
  "confidential-reader": FileLockIcon,
  "redact-before-send": EyeOffIcon,
  "health-journal": HeartPulseIcon,
  "follow-ups": ReplyIcon,
  "spending-tracker": ReceiptIcon,
  "calendar-conflicts": CalendarX2Icon,
  // App skills show their app's logo, like Email helper's Gmail.
  docs: GoogleDocsLogo,
  sheets: GoogleSheetsLogo,
  notion: NotionLogo,
  outlook: OutlookLogo,
  slack: SlackLogo,
  zoom: ZoomLogo,
}
