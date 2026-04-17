require('dotenv').config()

const MEEGLE = {
  MCP_TOKEN: process.env.MEEGLE_MCP_TOKEN || 'm-AB-6ec0b38e-918d-49c4-87b6-b5245d70223e',
  PLUGIN_ID: process.env.MEEGLE_PLUGIN_ID || 'MII_AB6187EEC144A755',
  PLUGIN_SECRET: process.env.MEEGLE_PLUGIN_SECRET || '01CAAD136B6A9AD721DAC5BC3256E19C',
  USER_KEY: process.env.MEEGLE_USER_KEY || '7387315167035506693',
  PROJECT_KEY: process.env.MEEGLE_PROJECT_KEY || '68e51b4bd7e0f8a009d95de0',
  SPACE_NAME: 'Master',
  MCP_URL: 'https://project.larksuite.com/mcp_server/v1',
  VERSION_TYPE: '694bb1660a4157dc2169b58e',
  SPRINT_TYPE: '695346d8910bcecf320ecd0d',
}

// All Release version service fields on the Version work item
// field_key -> human-readable name
const RELEASE_VERSION_FIELDS = {
  'field_cc301d': 'FE-H5',
  'field_6d65e0': 'FE-PC',
  'field_167388': 'FE-APP (main/sub)',
  'field_c23a76': 'monthly event',
  'field_f51aab': 'FPMS',
  'field_9d754d': 'NT',
  'field_75671d': 'NT auth/player',
  'field_1e9b82': 'NT Payment',
  'field_3a27c5': 'CPMS xFPMS (NT)packet',
  'field_f3d7ac': 'CCMS FE/BO',
  'field_0de32e': 'Dos / Flink',
  'field_779392': 'NT Proposal',
  'field_c66070': 'CRS',
  'field_e793a0': 'FE Sub-domain',
  'field_249902': 'Service',
}

// Lark rollout name -> Meegle field_key
// Multiple rollouts can map to the same field
const ROLLOUT_TO_FIELD = {
  'payment-rollout':       'field_1e9b82', // NT Payment
  'risk-analysis-rollout': 'field_9d754d', // NT
  'rc-client':             'field_9d754d', // NT
  'backend-apiserver':     'field_9d754d', // NT
  'recommend-rollout':     'field_9d754d', // NT
  'auth-rollout':          'field_75671d', // NT auth/player
  'player-rollout':        'field_75671d', // NT auth/player
  'promotion-rollout':     'field_9d754d', // NT
  'proposal-rollout':      'field_779392', // NT Proposal
}

// Sprint node names & order
const SPRINT_NODES = ['Sprint Planning', 'In Progress', 'Sprint Review', 'Sprint Retrospective']
const VERSION_RELEASE_PROD_NODE = 'Release PROD'
const SPRINT_TARGET_NODE = 'Sprint Review'

// Version field that links back to Sprint
const VERSION_ASSOCIATED_SPRINT_FIELD = 'field_a7d770'

module.exports = {
  MEEGLE,
  RELEASE_VERSION_FIELDS,
  ROLLOUT_TO_FIELD,
  SPRINT_NODES,
  VERSION_RELEASE_PROD_NODE,
  SPRINT_TARGET_NODE,
  VERSION_ASSOCIATED_SPRINT_FIELD,
}
