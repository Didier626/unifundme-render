export interface DashboardStats {
  totalUsers: number;
  totalCampaigns: number;
  totalFunded: number;
}

export interface SystemUser {
  id: string;
  email: string;
  created_at: string;
  is_active: boolean;
  status_version: number;
  can_suspend: boolean;
  can_reactivate: boolean;
  can_view_history: boolean;
}

export interface UserStatusHistoryPage {
  entries: { id: string; actorId: string; actorEmail: string | null; fromActive: boolean; toActive: boolean; version: number; reason: string; createdAt: string }[];
  page: number;
  totalPages: number;
}

export interface SystemCampaign {
  campaign_type: string;
  id: string;
  title: string;
  status: string;
  goal_amount: string;
  current_amount: string;
  currency?: string | null;
  created_at: string;
  creator_email: string;
  creator_name: string;
}

export interface AdminUser {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  access_level: string;
  is_active: boolean;
  email: string;
}

export interface RewardTier {
  title: string;
  min_percentage: number;
  max_percentage: number;
  description: string;
  delivery_date: string;
}

export interface PendingCampaign {
  id: string;
  title: string;
  campaign_type: string;
  entrepreneur_name: string;
  video_url?: string;
  category_name: string;
  goal_amount: string;
  created_at: string;
  audit_score?: number;
}

export interface PendingCampaignDetail {
  id: string;
  title: string;
  slug: string;
  status: string;
  campaign_type: string;
  cover_image_url?: string;
  main_image_url?: string;
  short_description: string;
  audit_score?: number;
  description: string;
  reward_tiers?: RewardTier[];
  goal_amount: string;
  current_amount: number;
  investor_count: number;
  currency: string;
  start_date: string;
  end_date: string | null;
  location?: string;
  category_name: string;
  entrepreneur_first_name: string;
  entrepreneur_last_name: string;
  entrepreneur_email: string;
  entrepreneur_bio?: string;
  entrepreneur_avatar?: string;
  entrepreneur_linkedin?: string;
  entrepreneur_website?: string;
  media?: {url: string; type: string}[];
  min_investment?: number;
  max_investment?: number;
  subtitle?: string;
  risks_and_challenges?: string;
  video_url?: string;
  tags?: string[];
  social_links?: Record<string, string>;
}

export interface CampaignHistoryItem {
  id: string;
  from_status: string | null;
  to_status: string;
  feedback: string | null;
  created_at: string;
  changed_by_email: string;
  changed_by_name: string;
}

export interface FinancialMovementAuditItem {
  id: string;
  source: 'manual' | 'investment' | 'refund' | 'withdrawal' | 'legacy';
  investmentId: string | null;
  version: number;
  hasBeenReviewed: boolean;
  canReview: boolean;
  history?: FinancialMovementHistoryEntry[];
  campaignId: string;
  campaignTitle: string;
  campaignStatus: string;
  campaignCurrency: string;
  campaignGoal: number;
  campaignCurrentAmount: number;
  createdBy: string;
  creatorEmail: string;
  creatorName: string;
  type: 'income' | 'expense' | 'transfer';
  concept: string;
  category: string;
  amount: number;
  currency: string;
  movementDate: string;
  referenceNumber: string | null;
  receiptUrl: string | null;
  hasReceipt: boolean;
  notes: string | null;
  status: 'pending' | 'verified' | 'flagged' | 'rejected';
  reviewedBy: string | null;
  reviewerEmail: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
  consistencyFlags?: Array<{
    code: string;
    severity: 'info' | 'warning' | 'danger';
    message: string;
  }>;
}

export interface FinancialMovementHistoryEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  action: 'created' | 'updated' | 'receipt_replaced' | 'reviewed' | 'deleted' | 'legacy_snapshot';
  version: number;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  createdAt: string;
}

export interface CampaignFinancialAudit {
  campaign: {
    id: string;
    title: string;
    status: string;
    goalAmount: number;
    currentAmount: number;
    currency: string;
  };
  ledger: import('./campaign.types').FinancialLedgerResponse;
  fundingPlanComparison: {
    id: string;
    category: string;
    description: string | null;
    budgetedAmount: number;
    budgetedPercentage: number;
    spentAmount: number;
    variance: number;
    isOverbudget: boolean;
    expensesCount: number;
    missingReceiptCount: number;
    flaggedCount: number;
  }[];
  unbudgetedExpenses: FinancialMovementAuditItem[];
  inconsistencies: {
    missingReceiptsCount: number;
    missingReceipts: FinancialMovementAuditItem[];
    flaggedCount: number;
    flaggedMovements: FinancialMovementAuditItem[];
    overbudgetCount: number;
    unbudgetedExpensesCount: number;
  };
  milestonesAudit: { totalMilestones: number; completedMilestones: number; totalEvidences: number };
}

export interface FinancialAuditSummary {
  totalMovements: number;
  totalExpenses: number;
  totalIncomes: number;
  pendingCount: number;
  flaggedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  expensesWithoutReceiptCount: number;
  campaignsWithIrregularitiesCount: number;
  topFlaggedCategories: Array<{
    category: string;
    count: number;
    total_amount: number;
  }>;
  recentPending: FinancialMovementAuditItem[];
  recentFlagged: FinancialMovementAuditItem[];
}
