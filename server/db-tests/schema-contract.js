'use strict';

// Independent transcription of Phase 1 plus the approved Phase 4 auth changes. This is deliberately
// not generated from Prisma: it catches missing/extra columns and wrong types.
// ?: nullable; t: timestamptz(6); vN: varchar(N); other type codes are below.
const columns = {
  users: 'id:u username:v30 email:v255 password_hash:x? display_name:v60 avatar_id:s avatar_color:v7 preferred_units:v2 bio:v140 home_region_id:u? role:SystemRole verified_at:t? deletion_at:t? suspended_at:t? created_at:t updated_at:t',
  auth_tokens: 'id:u user_id:u kind:TokenKind token_hash:v64 expires_at:t used_at:t? created_at:t family_id:u? revoked_at:t? replaced_by_id:u? user_agent:x? ip_hash:v64? grace_replayed_at:t?',
  auth_identities: 'id:u user_id:u provider:AuthProvider provider_subject:v255 email_at_signup:v255 created_at:t last_used_at:t?',
  user_privacy_settings: 'user_id:u hide_route:o home_hex:b? hide_radius_m:i consent_at:t? terms_version:v10? profile_visibility:ProfileVisibility appear_on_leaderboards:o',
  display_name_history: 'id:u user_id:u display_name:v60 name_key:x changed_at:t reserved_until:t',
  user_consents: 'id:b user_id:u type:ConsentType version:v32 accepted:o created_at:t',
  data_exports: 'id:u user_id:u status:ExportStatus encryption_key:y created_at:t expires_at:t completed_at:t?',
  teams: 'id:u name:v50 color_hex:v7 invite_code:v12 created_at:t',
  team_members: 'user_id:u team_id:u role:TeamRole joined_at:t',
  follows: 'follower_id:u followee_id:u status:FollowStatus created_at:t',
  run_kudos: 'run_id:u user_id:u created_at:t',
  run_comments: 'id:u run_id:u user_id:u body:v500 created_at:t deleted_at:t?',
  user_blocks: 'blocker_id:u blocked_id:u created_at:t',
  content_reports: 'id:u reporter_id:u? target_type:ReportTarget target_id:u reason:ReportReason note:v300? status:ReportStatus created_at:t',
  badges: 'id:u code:v40 name:v80 description:x? criteria:BadgeCriteria threshold:i',
  user_badges: 'user_id:u badge_id:u awarded_at:t',
  seasons: 'id:u name:v60 starts_at:t ends_at:t status:SeasonStatus',
  season_scores: 'season_id:u user_id:u hexes_held:i distance_m:b final_rank:i',
  user_stats: 'user_id:u total_runs:i total_dist_m:b streak_days:i best_streak:i last_run_on:d? updated_at:t',
  runs: 'id:u user_id:u client_run_id:u started_at:t ended_at:t? distance_m:i duration_s:i? route_polyline:x h3_resolution:s status:RunStatus mock_gps:o app_version:v20 created_at:t run_signals:j deleted_at:t? title:v80? description:x? perceived_effort:s? hidden_from_feed:o gear_id:u?',
  run_points: 'id:b run_id:u seq:i lat:f lng:f recorded_at:t accuracy_m:r speed_mps:r? provider:v16 is_mock:o?',
  run_flags: 'id:u run_id:u zone_id:u? reason:FlagReason details:x? status:FlagStatus reporter_id:u? resolver_id:u? created_at:t resolved_at:t?',
  hex_ownership: 'h3_index:b owner_id:u run_id:u claimed_at:t cooldown_until:t',
  run_hexes: 'run_id:u h3_index:b outcome:HexOutcome prev_owner_id:u? created_at:t',
  restricted_zones: 'id:u name:v100 reason:x active:o created_at:t',
  restricted_zone_hexes: 'zone_id:u h3_index:b',
  regions: 'id:u name:v80 city:v80 created_at:t',
  region_cells: 'region_id:u parent_h3:b',
  devices: 'id:u user_id:u fcm_token:v255 platform:v10 app_version:v20 last_seen_at:t created_at:t',
  notification_preferences: 'user_id:u push_enabled:o hex_lost:o kudos:o comment:o follower:o team:o challenge:o goal:o season:o quiet_start_min:s? quiet_end_min:s? utc_offset_min:s',
  notifications: 'id:u user_id:u type:NotificationType title:v100 body:x? read_at:t? created_at:t',
  admin_actions: 'id:u admin_id:u action:v50 target_type:v30 target_id:u note:x? created_at:t',
  login_attempts: 'id:b email:v255 ip_address:v45 success:o created_at:t',
  game_settings: 'key:v50 value:x description:x? updated_at:t',
  app_releases: 'id:u version_code:i version_name:v20 apk_url:x sha256:v64 changelog:x? is_active:o published_at:t',
  goals: 'id:u user_id:u metric:GoalMetric period:GoalPeriod target_value:i created_at:t archived_at:t?',
  challenges: 'id:u title:v80 description:v500? metric:GoalMetric target_value:i starts_at:t ends_at:t team_id:u? created_by:u? created_at:t',
  challenge_participants: 'challenge_id:u user_id:u joined_at:t completed_at:t?',
  gear: 'id:u user_id:u name:v60 brand:v40? kind:GearKind start_distance_m:i retire_at_m:i? retired_at:t? created_at:t',
};

const types = { j: 'jsonb', u: 'uuid', x: 'text', y: 'bytea', t: 'timestamp(6) with time zone', b: 'bigint', i: 'integer', s: 'smallint', d: 'date', o: 'boolean', f: 'double precision', r: 'real' };
function expectedColumns() {
  return Object.entries(columns).flatMap(([table, fields]) => fields.split(' ').map((field) => {
    const [column, spec] = field.split(':');
    const nullable = spec.endsWith('?');
    const code = spec.replace(/\?$/, '');
    const type = types[code] || (/^v\d+$/.test(code) ? `character varying(${code.slice(1)})` : `"${code}"`);
    return { table, column, type, nullable };
  })).sort((a, b) => `${a.table}.${a.column}`.localeCompare(`${b.table}.${b.column}`));
}

const enums = {
  SystemRole: ['RUNNER', 'ADMIN'],
  TokenKind: ['REFRESH', 'PASSWORD_RESET', 'EMAIL_VERIFY'],
  AuthProvider: ['PASSWORD', 'GOOGLE'],
  ProfileVisibility: ['PUBLIC', 'FOLLOWERS', 'PRIVATE'],
  ConsentType: ['LOCATION', 'TERMS', 'PRIVACY'],
  ExportStatus: ['PENDING', 'READY', 'FAILED'],
  TeamRole: ['CAPTAIN', 'MEMBER'],
  SeasonStatus: ['UPCOMING', 'ACTIVE', 'ENDED'],
  BadgeCriteria: ['TOTAL_DISTANCE', 'HEX_COUNT', 'STREAK_DAYS', 'RUN_COUNT'],
  RunStatus: ['UPLOADING', 'PENDING', 'VALID', 'FLAGGED', 'REJECTED', 'ACTIVE', 'PENDING_VALIDATION'],
  HexOutcome: ['CAPTURED', 'REFRESHED', 'ON_COOLDOWN', 'RESTRICTED'],
  FlagReason: ['SPEED_LIMIT', 'GPS_JUMP', 'VEHICLE_PATTERN', 'MOCK_LOCATION', 'RESTRICTED_ZONE', 'USER_REPORT'],
  FlagStatus: ['OPEN', 'DISMISSED', 'CONFIRMED'],
  NotificationType: ['HEX_LOST', 'RUN_VALIDATED', 'RUN_FLAGGED', 'BADGE_EARNED', 'SEASON_ENDED', 'SYSTEM', 'KUDOS', 'COMMENT', 'FOLLOWER', 'FOLLOW_REQUEST', 'TEAM', 'CHALLENGE', 'GOAL'],
  FollowStatus: ['ACCEPTED', 'PENDING'],
  ReportTarget: ['RUN', 'COMMENT', 'USER'],
  ReportReason: ['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'CHEATING', 'OTHER'],
  ReportStatus: ['OPEN', 'REVIEWED', 'DISMISSED'],
  GoalMetric: ['DISTANCE', 'RUNS', 'HEXES'],
  GoalPeriod: ['WEEK', 'MONTH', 'YEAR'],
  GearKind: ['SHOES'],
};

// Child.column, parent.column, PostgreSQL ON DELETE action (c=CASCADE, n=SET NULL).
const foreignKeys = [
  ['users.home_region_id', 'regions.id', 'n'],
  ['display_name_history.user_id', 'users.id', 'c'],
  ['user_consents.user_id', 'users.id', 'c'],
  ['data_exports.user_id', 'users.id', 'c'],
  ['auth_tokens.user_id', 'users.id', 'c'],
  ['auth_tokens.replaced_by_id', 'auth_tokens.id', 'a'],
  ['auth_identities.user_id', 'users.id', 'c'],
  ['user_privacy_settings.user_id', 'users.id', 'c'],
  ['team_members.user_id', 'users.id', 'c'], ['team_members.team_id', 'teams.id', 'c'],
  ['follows.follower_id', 'users.id', 'c'], ['follows.followee_id', 'users.id', 'c'],
  ['user_badges.user_id', 'users.id', 'c'], ['user_badges.badge_id', 'badges.id', 'c'],
  ['season_scores.season_id', 'seasons.id', 'c'], ['season_scores.user_id', 'users.id', 'c'],
  ['user_stats.user_id', 'users.id', 'c'], ['runs.user_id', 'users.id', 'c'],
  ['run_points.run_id', 'runs.id', 'c'], ['run_flags.run_id', 'runs.id', 'c'],
  ['run_flags.zone_id', 'restricted_zones.id', 'n'], ['run_flags.reporter_id', 'users.id', 'n'], ['run_flags.resolver_id', 'users.id', 'n'],
  ['hex_ownership.owner_id', 'users.id', 'c'], ['hex_ownership.run_id', 'runs.id', 'c'],
  ['run_hexes.run_id', 'runs.id', 'c'], ['restricted_zone_hexes.zone_id', 'restricted_zones.id', 'c'],
  ['region_cells.region_id', 'regions.id', 'c'], ['devices.user_id', 'users.id', 'c'], ['notifications.user_id', 'users.id', 'c'], ['notification_preferences.user_id', 'users.id', 'c'],
  ['run_kudos.run_id', 'runs.id', 'c'], ['run_kudos.user_id', 'users.id', 'c'],
  ['run_comments.run_id', 'runs.id', 'c'], ['run_comments.user_id', 'users.id', 'c'],
  ['user_blocks.blocker_id', 'users.id', 'c'], ['user_blocks.blocked_id', 'users.id', 'c'],
  ['content_reports.reporter_id', 'users.id', 'n'],
  ['goals.user_id', 'users.id', 'c'],
  ['challenges.team_id', 'teams.id', 'c'], ['challenges.created_by', 'users.id', 'n'],
  ['challenge_participants.challenge_id', 'challenges.id', 'c'], ['challenge_participants.user_id', 'users.id', 'c'],
  ['runs.gear_id', 'gear.id', 'n'], ['gear.user_id', 'users.id', 'c'],
];

const keys = {
  users: ['p:id', 'u:username', 'u:email'], auth_tokens: ['p:id', 'u:token_hash'],
  auth_identities: ['p:id', 'u:provider,provider_subject'],
  display_name_history: ['p:id'], user_consents: ['p:id'], data_exports: ['p:id'],
  user_privacy_settings: ['p:user_id'], teams: ['p:id', 'u:name', 'u:invite_code'],
  team_members: ['p:user_id'], follows: ['p:follower_id,followee_id'],
  badges: ['p:id', 'u:code'], user_badges: ['p:user_id,badge_id'],
  seasons: ['p:id', 'u:name'], season_scores: ['p:season_id,user_id'], user_stats: ['p:user_id'],
  runs: ['p:id', 'u:user_id,client_run_id'], run_points: ['p:id', 'u:run_id,seq'], run_flags: ['p:id'],
  hex_ownership: ['p:h3_index'], run_hexes: ['p:run_id,h3_index'], restricted_zones: ['p:id', 'u:name'],
  restricted_zone_hexes: ['p:zone_id,h3_index'], regions: ['p:id', 'u:name'], region_cells: ['p:region_id,parent_h3'],
  devices: ['p:id', 'u:fcm_token'], notifications: ['p:id'], notification_preferences: ['p:user_id'], admin_actions: ['p:id'], login_attempts: ['p:id'], goals: ['p:id'], challenges: ['p:id'], challenge_participants: ['p:challenge_id,user_id'], gear: ['p:id'],
  run_kudos: ['p:run_id,user_id'], run_comments: ['p:id'], user_blocks: ['p:blocker_id,blocked_id'], content_reports: ['p:id'],
  game_settings: ['p:key'], app_releases: ['p:id', 'u:version_code'],
};

const indexes = [
  'users:home_region_id', 'display_name_history:name_key,reserved_until',
  'display_name_history:user_id,changed_at', 'user_consents:user_id,type,id', 'data_exports:expires_at',
  'auth_tokens:user_id,kind', 'auth_tokens:family_id', 'auth_identities:user_id', 'runs:user_id,started_at', 'run_flags:status,created_at',
  'hex_ownership:owner_id,claimed_at', 'run_hexes:h3_index', 'devices:user_id',
  'notifications:user_id,read_at', 'login_attempts:email,created_at',
  'run_kudos:user_id,created_at', 'run_comments:run_id,created_at,id', 'follows:followee_id', 'runs:started_at',
  'goals:user_id', 'challenges:ends_at', 'challenges:team_id', 'challenge_participants:user_id', 'gear:user_id', 'runs:gear_id',
  'hex_ownership:run_id', 'run_flags:run_id', 'run_flags:reporter_id', 'run_flags:resolver_id', 'run_flags:zone_id',
  'run_comments:user_id', 'season_scores:user_id', 'user_badges:badge_id', 'user_blocks:blocked_id',
  'content_reports:reporter_id', 'challenges:created_by', 'auth_tokens:replaced_by_id',
  'team_members:team_id', 'data_exports:user_id',
];

// CHECK constraints added by 20261202000100_schema_checks (guarded: each is skipped on a database whose rows violate it).
const addedChecks = [
  'runs_h3_resolution_check',
  'runs_app_version_check',
  'user_privacy_hide_radius_check',
  'user_privacy_home_hex_check',
  'user_stats_nonnegative_check',
  'user_stats_best_streak_check',
  'season_scores_values_check',
  'season_scores_rank_check',
  'hex_ownership_h3_index_check',
  'run_hexes_h3_index_check',
  'restricted_zone_hexes_h3_index_check',
  'region_cells_parent_h3_check',
  'run_flags_resolved_state_check',
  'devices_platform_check',
  'devices_fcm_token_check',
  'notifications_title_check',
  'teams_name_check',
  'teams_color_hex_check',
  'teams_invite_code_check',
  'app_releases_version_code_check',
  'app_releases_version_name_check',
  'app_releases_sha256_check',
  'app_releases_apk_url_check',
  'challenge_participants_completion_check',
  'gear_name_check',
  'regions_name_check',
  'restricted_zones_name_check',
  'admin_actions_action_check',
  'game_settings_key_check',
  'login_attempts_ip_check',
];

module.exports = { columns, expectedColumns, enums, foreignKeys, keys, indexes, addedChecks };
