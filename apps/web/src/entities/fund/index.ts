// Public API of the fund entity (browser and server). Server-only: @/entities/fund/server.
export {
  byOrganisation,
  fundsByRange,
  groupByRange,
  LEVEL_LABEL,
  LINK_LABEL,
  MAX_LEADS,
  onlyFund,
  personName,
  roleText,
  shareClassLabel,
  SIDE_LABEL,
  splitMembers,
  type FundContact,
  type FundDetail,
  type FundDocument,
  type FundMember,
  type Level,
  type MyFund,
  type Person,
  type RangeGroup,
  type RangeRef,
  type ShareClass,
  type Side,
} from "./model/types";
export { FollowerList, type FollowerRow } from "./ui/FollowerList";
export { FundRolePill } from "./ui/FundRolePill";
export { FundTeam } from "./ui/FundTeam";
export { ShareClassList } from "./ui/ShareClassList";
