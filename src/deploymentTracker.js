const Database = require('better-sqlite3')
const path = require('path')

const db = new Database(path.join(__dirname, '../deployments.db'))

db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rollout_name TEXT NOT NULL,
    field_key TEXT NOT NULL,
    version TEXT NOT NULL,
    deployed_at TEXT NOT NULL,
    UNIQUE(field_key, version)
  );

  CREATE TABLE IF NOT EXISTS version_transitions (
    version_id TEXT PRIMARY KEY,
    sprint_id TEXT,
    transitioned_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sprint_transitions (
    sprint_id TEXT PRIMARY KEY,
    transitioned_at TEXT NOT NULL
  );
`)

function recordDeployment(rolloutName, fieldKey, version) {
  const now = new Date().toISOString()
  db.prepare(`
    INSERT OR REPLACE INTO deployments (rollout_name, field_key, version, deployed_at)
    VALUES (?, ?, ?, ?)
  `).run(rolloutName, fieldKey, version, now)
  console.log(`[Tracker] Recorded: ${rolloutName} → field ${fieldKey} v${version}`)
}

// Check if a specific field:version combo is already deployed
function isDeployed(fieldKey, version) {
  const row = db.prepare('SELECT 1 FROM deployments WHERE field_key = ? AND version = ?').get(fieldKey, version)
  return !!row
}

// Check all required field:version pairs are deployed
function areAllDeployed(serviceFields) {
  // serviceFields: { field_key: version_value, ... }
  for (const [fieldKey, version] of Object.entries(serviceFields)) {
    if (!isDeployed(fieldKey, version)) return false
  }
  return true
}

function recordVersionTransition(versionId, sprintId) {
  db.prepare(`
    INSERT OR REPLACE INTO version_transitions (version_id, sprint_id, transitioned_at)
    VALUES (?, ?, ?)
  `).run(String(versionId), String(sprintId || ''), new Date().toISOString())
}

function recordSprintTransition(sprintId) {
  db.prepare(`
    INSERT OR REPLACE INTO sprint_transitions (sprint_id, transitioned_at)
    VALUES (?, ?)
  `).run(String(sprintId), new Date().toISOString())
}

function hasVersionTransitioned(versionId) {
  return !!db.prepare('SELECT 1 FROM version_transitions WHERE version_id = ?').get(String(versionId))
}

function hasSprintTransitioned(sprintId) {
  return !!db.prepare('SELECT 1 FROM sprint_transitions WHERE sprint_id = ?').get(String(sprintId))
}

function getAllDeployments() {
  return db.prepare('SELECT * FROM deployments ORDER BY deployed_at DESC').all()
}

module.exports = {
  recordDeployment,
  isDeployed,
  areAllDeployed,
  recordVersionTransition,
  recordSprintTransition,
  hasVersionTransitioned,
  hasSprintTransitioned,
  getAllDeployments,
}
