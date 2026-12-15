import type { Tone } from "@/components/ui";
import type {
  ApprovalStatus,
  CampaignStatus,
  CommissionStatus,
  IntegrationStatus,
  MarketingApprovalStatus,
  MarketingLeadStatus,
  MarketingPriority,
  PostStatus,
  DealStage,
  InventoryStatus,
  KycStatus,
  LeadStatus,
  ListingStatus,
  PaymentStatus,
  PublicationStatus,
  RiskRating,
} from "./db-types";

export const kycTone = (s: KycStatus | null): Tone =>
  s === "approved" ? "green" : s === "pending" ? "amber" : s === "rejected" || s === "expired" ? "red" : "gray";

export const riskTone = (r: RiskRating | null): Tone => (r === "high" ? "red" : r === "medium" ? "amber" : r === "low" ? "green" : "gray");

export const leadTone = (s: LeadStatus): Tone =>
  s === "converted" ? "green" : s === "lost" ? "gray" : s === "in_pool" ? "amber" : s === "new" ? "blue" : "teal";

export const listingTone = (s: ListingStatus): Tone =>
  s === "active" ? "green" : s === "under_offer" ? "amber" : s === "sold" ? "teal" : s === "draft" ? "blue" : "gray";

export const inventoryTone = (s: InventoryStatus): Tone =>
  s === "available" ? "green" : s === "on_hold" || s === "reserved" ? "amber" : s === "booked" || s === "sold" ? "teal" : "gray";

export const dealTone = (s: DealStage): Tone =>
  s === "closed" ? "green" : s === "fallen_through" || s === "cancelled" ? "red" : "teal";

export const paymentTone = (s: PaymentStatus): Tone =>
  s === "paid" ? "green" : s === "partially_paid" || s === "due" ? "amber" : s === "bounced" ? "red" : "gray";

export const commissionTone = (s: CommissionStatus): Tone =>
  s === "received" ? "green" : s === "invoiced" || s === "eligible" ? "amber" : s === "written_off" ? "red" : "gray";

export const approvalTone = (s: ApprovalStatus): Tone =>
  s === "approved" ? "green" : s === "rejected" ? "red" : s === "pending" ? "amber" : "gray";

export const publicationTone = (s: PublicationStatus): Tone =>
  s === "published" ? "green" : s === "pending" ? "amber" : s === "error" ? "red" : "gray";

export const payoutBatchTone = (s: "pending_approval" | "approved" | "rejected" | "paid"): Tone =>
  s === "paid" ? "green" : s === "approved" ? "teal" : s === "rejected" ? "red" : "amber";

// ---- Marketing Center ----

export const marketingLeadTone = (s: MarketingLeadStatus): Tone =>
  s === "converted" ? "green" : s === "lost" ? "red" : s === "new" ? "blue" : s === "follow_up" ? "amber" : s === "contacted" ? "gray" : "teal";

export const priorityTone = (p: MarketingPriority): Tone => (p === "urgent" ? "red" : p === "high" ? "amber" : p === "low" ? "gray" : "blue");

export const postTone = (s: PostStatus): Tone =>
  s === "published" ? "green" : s === "scheduled" ? "teal" : s === "approved" ? "blue" : s === "pending_approval" ? "amber" : s === "rejected" || s === "failed" ? "red" : "gray";

export const campaignTone = (s: CampaignStatus): Tone =>
  s === "active" ? "green" : s === "approved" ? "blue" : s === "pending_approval" ? "amber" : s === "paused" ? "teal" : s === "rejected" ? "red" : "gray";

export const marketingApprovalTone = (s: MarketingApprovalStatus): Tone =>
  s === "approved" ? "green" : s === "pending" ? "amber" : s === "rejected" ? "red" : s === "changes_requested" ? "teal" : "gray";

export const integrationTone = (s: IntegrationStatus): Tone =>
  s === "connected" ? "green" : s === "pending_configuration" ? "amber" : s === "connection_error" ? "red" : "gray";
