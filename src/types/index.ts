export type UserRole = 'admin' | 'employee';
export type AccountStatus = 'pending' | 'active' | 'rejected' | 'deactivated';

// 직급: 대표, 이사, 본부장, 팀장, 실장, 과장, 대리, 주임, 관리자
export type AllowedPosition =
  | '대표'
  | '이사'
  | '본부장'
  | '팀장'
  | '실장'
  | '과장'
  | '대리'
  | '주임'
  | '관리자';

export interface UserProfile {
  uid: string;
  name: string;
  loginId?: string; // 개인 접속 아이디
  loginPassword?: string; // 개인 접속 비밀번호
  employeeNumber?: string; // 시스템 내부 식별코드
  team: string; // 소속 팀 e.g. 영업1팀, 영업2팀, 분양기획팀
  department?: string; // 하위 호환성 유지
  assignedSite?: string; // 하위 호환용 (직원정보 UI 미표시)
  position: AllowedPosition | string; // 직급: 대표, 이사, 본부장, 실장, 과장, 대리, 주임, 관리자
  phoneNumber: string; // 휴대전화 번호
  email: string;
  role: UserRole;
  status: AccountStatus;
  applicationNote?: string; // 등록 신청 시 메모
  rejectReason?: string;
  createdAt: string;
  updatedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
}

export interface CompanyTeam {
  id: string;
  name: string;
  description?: string;
  createdAt?: string;
}

export type PerformanceType = 'contract' | 'visitor';
export type PerformanceStatus = 'completed' | 'cancelled';
export type VisitorCategory = 'new' | 'revisit';

export interface PerformanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  team: string;
  department?: string; // 호환용
  siteName: string;
  type: PerformanceType;
  date: string; // YYYY-MM-DD
  yearMonth: string; // YYYY-MM
  // Contract specific
  contractIdentifier?: string; // 동·호수 or 계약식별정보
  contractCount?: number;
  // Visitor specific
  visitorCount?: number;
  visitorType?: VisitorCategory; // 신규내방 / 재방문
  funnelSource?: string; // 유입경로 (인터넷/SNS, 전화문의, 현수막/전단, 지인소개, 워크인, 기타)
  
  status: PerformanceStatus;
  cancelReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  memo?: string;
  // CRM linkage (optional, preserves full compatibility with existing records)
  source?: 'manual' | 'crm_auto';
  customerId?: string;
  visitId?: string;
  siteId?: string;
  isTestData?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface PerformanceAuditLog {
  id: string;
  performanceId: string;
  action: 'create' | 'update' | 'cancel' | 'restore';
  performedBy: string;
  performedByName: string;
  details: string;
  isTestData?: boolean;
  timestamp: string;
}

export interface ProjectSite {
  id: string;
  name: string;
  location: string;
  status: 'active' | 'completed' | 'upcoming';
  description?: string;
  createdAt?: string;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  isImportant: boolean;
  authorId: string;
  authorName: string;
  createdAt: string;
  updatedAt?: string;
}

export interface InternalEvent {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: 'upcoming' | 'ongoing' | 'ended';
  howToParticipate: string;
  authorId: string;
  authorName?: string;
  createdAt: string;
  updatedAt?: string;
}

export type AwardCriteria = 'contract' | 'visitor' | 'contribution';

export interface EmployeeOfTheMonth {
  id: string;
  yearMonth: string; // YYYY-MM
  employeeId: string;
  employeeName: string;
  team: string;
  department?: string;
  assignedSite?: string;
  position?: string;
  criteriaCategory: AwardCriteria;
  reason: string;
  isPublic: boolean;
  awardedBy: string;
  awardedAt: string;
}

// 자료실 첨부파일 상세 정보 (Persistent File Attachment)
export interface ResourceAttachment {
  id: string;
  resourceId: string;
  fileName: string;
  fileSize: string;
  fileSizeBytes: number;
  fileType: string; // 확장자 (pdf, docx, xlsx, hwp 등)
  mimeType: string;
  storagePath?: string;
  totalChunks?: number;
  uploadedAt: string;
  uploadedBy: string;
  uploaderName?: string;
  dataUrl?: string;
}

// 자료실 (Resources / Reference Board)
export interface ResourceItem {
  id: string;
  title: string;
  category: string; // 분양 브로슈어, 계약서 양식, 분양공고문, 세무/법률 가이드, 사업지 분석자료, 기타 서식
  description: string;
  fileName?: string; // 하위 호환성 유지
  fileSize?: string;
  fileUrl?: string;
  attachments?: ResourceAttachment[]; // 다중 첨부파일 지원
  authorId: string;
  authorName: string;
  authorTeam: string;
  authorPosition: string;
  createdAt: string;
  updatedAt?: string;
  downloadCount: number;
}

// 개인일정표 (Personal Calendar Schedule)
export interface PersonalSchedule {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  title: string;
  category: '고객상담' | '내방예약' | '계약체결' | '납부안내' | '외근/업무' | '기타';
  location?: string;
  memo?: string;
  completed: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface MonthlyStats {
  yearMonth: string;
  totalContracts: number;
  validContracts: number;
  cancelledContracts: number;
  totalVisitors: number;
  newVisitors: number;
  revisitVisitors: number;
}

// 사내 알림 (App Notifications - 사내자료실, 사내 공지사항, 프로모션&이벤트, 이달의 우수직원, 계약 축하 피드)
export type NotificationCategory = 'resource' | 'notice' | 'event' | 'star' | 'celebration';

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  categoryLabel: string; // '사내자료실' | '사내 공지' | '프로모션&이벤트' | '이달의 우수직원' | '계약 축하'
  title: string;
  message: string;
  targetMenu: string; // 'resources' | 'notices' | 'events' | 'employee_of_the_month' | 'contract_celebrations'
  targetId: string;
  createdAt: string; // ISO string
  authorName?: string;
  isImportant?: boolean;
  isRead?: boolean;
  isFirestoreDoc?: boolean;
  itemData?: Notice | ResourceItem | InternalEvent | EmployeeOfTheMonth;
}

// -------------------------------------------------------------
// CRM (고객관리)
// -------------------------------------------------------------
export type CustomerStatus =
  | '상담완료'
  | '계약완료'
  | '신규'
  | '상담 중'
  | '방문 예정'
  | '방문 완료'
  | '관심 높음'
  | '보류'
  | '계약 완료'
  | '이탈';

export type CustomerContractStage =
  | '상담 전'
  | '상담 진행'
  | '계약 협의'
  | '계약 완료'
  | '계약 취소';

export type CustomerVisitType = '최초 방문' | '재방문' | '사전 예약 방문' | '워크인';
export type CustomerVisitResult = '관심 높음' | '추가 상담 필요' | '계약 협의' | '보류' | '기타';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  phoneMasked: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  teamName: string;
  teamId?: string;
  siteId: string;
  siteName: string;
  customerCategory: string;
  interestSites: string[];
  interestType: string;
  consultationSummary: string;
  funnelSource: string;
  status: CustomerStatus;
  contractStage: CustomerContractStage;
  memo: string;
  registeredDate: string; // YYYY-MM-DD
  lastVisitDate?: string; // YYYY-MM-DD
  linkedContractPerformanceIds?: string[];
  isDeleted: boolean;
  isTestData?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  createdByName: string;
}

export interface CustomerVisit {
  id: string;
  customerId: string;
  siteId: string;
  siteName: string;
  visitDateTime: string; // YYYY-MM-DDTHH:mm
  visitDate: string; // YYYY-MM-DD
  employeeId: string;
  employeeName: string;
  teamName: string;
  teamId?: string;
  visitType: CustomerVisitType;
  consultation: string;
  result: CustomerVisitResult;
  memo: string;
  isFirstVisitForSite: boolean;
  linkedPerformanceId: string | null;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  isTestData?: boolean;
}

export interface CustomerSiteVisit {
  id: string; // ${customerId}__${siteId}
  customerId: string;
  siteId: string;
  siteName: string;
  firstVisitId: string;
  firstVisitDate: string;
  performanceId: string; // perf_crm_${customerId}_${siteId}
  employeeId: string;
  employeeName: string;
  teamName: string;
  teamId?: string;
  isTestData?: boolean;
  createdAt: string;
}

export interface CustomerAuditLog {
  id: string;
  customerId: string;
  action: 'create' | 'update' | 'assign' | 'visit' | 'view' | 'contract_link' | 'deactivate';
  performedBy: string;
  performedByName: string;
  performedByTeam: string;
  details: string;
  isTestData?: boolean;
  timestamp: string;
}

// -------------------------------------------------------------
// CONTRACT CELEBRATION FEED (계약 축하 피드 - 실적 시스템과 완전 분리)
// -------------------------------------------------------------
export interface CelebrationEmployeeOption {
  uid: string;
  name: string;
  team: string;
  department?: string;
  position: string;
  status: AccountStatus;
  role: UserRole;
}

export interface ContractCelebration {
  id: string;
  siteId: string;
  siteName: string;
  unitNumber: string;
  primaryCounselorId: string;
  primaryCounselorName: string;
  primaryCounselorTeam: string;
  primaryCounselorPosition: string;
  contractManagerId?: string | null;
  contractManagerName?: string | null;
  contractManagerTeam?: string | null;
  contractManagerPosition?: string | null;
  secondaryCounselorId?: string | null;
  secondaryCounselorName?: string | null;
  secondaryCounselorTeam?: string | null;
  secondaryCounselorPosition?: string | null;
  contractDate: string; // YYYY-MM-DD
  yearMonth: string; // YYYY-MM
  message?: string;
  imageUrl?: string | null;
  reactionCount: number;
  commentCount: number;
  status: 'published';
  authorId: string;
  authorName: string;
  authorPosition: string;
  authorTeam: string;
  createdAt: string; // client fallback ISO string
  createdAtServer?: unknown; // Firestore serverTimestamp
  updatedAt?: string;
  updatedAtServer?: unknown;
}

export interface ContractCelebrationComment {
  id: string;
  postId: string;
  content: string;
  authorId: string;
  authorName: string;
  authorPosition: string;
  authorTeam: string;
  isEdited?: boolean;
  createdAt: string;
  createdAtServer?: unknown;
  updatedAt?: string;
  updatedAtServer?: unknown;
}

export interface ContractCelebrationReaction {
  id: string; // ${postId}__${userId}
  postId: string;
  userId: string;
  userName: string;
  userPosition: string;
  userTeam: string;
  createdAt: string;
  createdAtServer?: unknown;
}

export interface UserNotificationDoc {
  id: string;
  userId: string;
  type: 'contract_celebration';
  title: string;
  message: string;
  postId: string;
  siteName: string;
  unitNumber: string;
  authorName: string;
  isRead: boolean;
  createdAt: string;
  createdAtServer?: unknown;
  readAt?: string;
  readAtServer?: unknown;
}

// -------------------------------------------------------------
// VAMOS LOUNGE (바모스 라운지 - 사내 커뮤니티, 기존 기능과 완전 분리)
// -------------------------------------------------------------
export type LoungePostStatus = 'published' | 'hidden';
export type LoungeViewMode = 'all' | 'board' | 'feed';
export type LoungeSortMode = 'latest' | 'popular';

export interface LoungeCategory {
  id: string;
  name: string;
  description?: string;
  order: number;
  isActive: boolean;
  isSystem?: boolean;
  createdAt: string;
  createdAtServer?: unknown;
  updatedAt?: string;
  updatedAtServer?: unknown;
}

export interface LoungePost {
  postId: string;
  categoryId: string;
  categoryNameSnapshot?: string;
  authorId: string;
  authorName: string;
  authorTeam: string;
  authorPosition?: string;
  title: string;
  content: string;
  imageUrls: string[]; // 'lounge_media://${mediaId}' references
  likeCount: number;
  commentCount: number;
  isPinned: boolean;
  status: LoungePostStatus;
  isEdited?: boolean;
  createdAt: string;
  createdAtServer?: unknown;
  updatedAt: string;
  updatedAtServer?: unknown;
}

export interface LoungeComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorTeam: string;
  authorPosition?: string;
  content: string;
  isEdited?: boolean;
  createdAt: string;
  createdAtServer?: unknown;
  updatedAt?: string;
  updatedAtServer?: unknown;
}

export interface LoungeReaction {
  id: string; // ${postId}__${userId}
  postId: string;
  userId: string;
  userName: string;
  userTeam: string;
  userPosition?: string;
  createdAt: string;
  createdAtServer?: unknown;
}

export interface LoungeMediaMeta {
  id: string;
  kind: 'meta';
  postId: string;
  authorId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  totalChunks: number;
  createdAt: string;
  createdAtServer?: unknown;
}

// -------------------------------------------------------------
// PWA WEB PUSH NOTIFICATIONS (신규 독립 컬렉션: push_subscriptions, push_delivery_logs)
// -------------------------------------------------------------
export type PushCategory =
  | 'contract_celebrations'
  | 'notices'
  | 'events'
  | 'employee_of_the_month';

export interface PushPreferences {
  contract_celebrations: boolean;
  notices: boolean;
  events: boolean;
  employee_of_the_month: boolean;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  userName: string;
  userTeam: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  preferences: PushPreferences;
  isStandalone: boolean;
  platform: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}



