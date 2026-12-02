// Publications: their types and labels, their card in a feed, their status, and the sandboxed frame
// their HTML content is shown in
export { frenchDate } from "./model/date";
export { FRAME_CSP, frameDocument, hasLinkedImages } from "./model/frame";
export {
  audienceText,
  CATEGORY_LABEL,
  EMAIL_STATUS_LABEL,
  personName,
  readingText,
  STATUS,
  TARGET_LABEL,
  type Category,
  type EmailStatus,
  type ManagedPublication,
  type PublicationActions,
  type PublicationDetail,
  type PublicationDocument,
  type PublicationStats,
  type PublicationStatus,
  type PublicationSummary,
  type Reader,
  type TargetFund,
  type TargetKind,
} from "./model/types";
export { PublicationCard } from "./ui/PublicationCard";
export { PublicationFrame } from "./ui/PublicationFrame";
export { PublicationStatusPill } from "./ui/PublicationStatusPill";
