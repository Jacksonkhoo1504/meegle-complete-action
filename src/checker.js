const meegle = require('./meegleClient')
const tracker = require('./deploymentTracker')
const { MEEGLE, RELEASE_VERSION_FIELDS, VERSION_RELEASE_PROD_NODE, SPRINT_TARGET_NODE } = require('./config')


/**
 * Main entry: called when a new deployment is received
 * 1. Find all Versions matching this service field + version
 * 2. For each Version, check if all its service fields are deployed
 * 3. If yes → complete Version's Release PROD node
 * 4. Find the associated Sprint → check if all Sprint Versions are done
 * 5. If yes → advance Sprint to Sprint Review
 */
async function onDeployment(rolloutName, fieldKey, version) {
  console.log(`\n[Checker] Processing: ${rolloutName} v${version} (field: ${fieldKey})`)

  // Find Versions in Meegle where this service field = this version
  const versions = await meegle.findVersionsByServiceField(fieldKey, version)
  if (versions.length === 0) {
    console.log(`[Checker] No matching Versions found for field ${fieldKey} = "${version}"`)
    return
  }

  console.log(`[Checker] Found ${versions.length} matching Version(s): ${versions.map(v => v.name).join(', ')}`)

  for (const ver of versions) {
    await processVersion(ver)
  }
}

async function processVersion(ver) {
  const versionId = ver.work_item_id
  console.log(`\n[Checker] Processing Version: "${ver.name}" (ID: ${versionId})`)

  if (tracker.hasVersionTransitioned(versionId)) {
    console.log(`[Checker] Version ${versionId} already transitioned, skipping`)
    return
  }

  // Get all service fields for this Version
  const serviceFields = await meegle.getVersionServiceFields(versionId)
  const nonEmpty = Object.entries(serviceFields).filter(
    ([key]) => RELEASE_VERSION_FIELDS[key] // only Release version fields
  )

  if (nonEmpty.length === 0) {
    console.log(`[Checker] Version "${ver.name}" has no Release version fields filled in`)
    return
  }

  console.log(`[Checker] Version "${ver.name}" service fields:`)
  for (const [key, val] of nonEmpty) {
    const fieldName = RELEASE_VERSION_FIELDS[key] || key
    const deployed = tracker.isDeployed(key, val)
    console.log(`  ${fieldName} = "${val}" → ${deployed ? '✓ deployed' : '✗ not yet'}`)
  }

  // Build map of field_key → version_value for all non-empty Release version fields
  const requiredDeployments = Object.fromEntries(
    nonEmpty.map(([key, val]) => [key, val])
  )

  const allDone = tracker.areAllDeployed(requiredDeployments)
  if (!allDone) {
    console.log(`[Checker] Not all services deployed for Version "${ver.name}", waiting...`)
    return
  }

  console.log(`[Checker] ✓ All services deployed for Version "${ver.name}"! Advancing to Release PROD...`)

  try {
    await meegle.advanceToNode(versionId, MEEGLE.VERSION_TYPE, VERSION_RELEASE_PROD_NODE)
    await meegle.completeReleaseProdNode(versionId)
    console.log(`[Checker] ✓ Version "${ver.name}" Release PROD completed`)
  } catch (err) {
    console.error(`[Checker] Failed to advance Version "${ver.name}" to Release PROD:`, err.message)
    return
  }

  // Find associated Sprints from the Version's Associated Sprint field
  const sprintIds = ver.associated_sprint.map(s => s.key)
  tracker.recordVersionTransition(versionId, sprintIds[0])

  for (const sprintId of sprintIds) {
    await processSprintCheck(sprintId)
  }
}

async function processSprintCheck(sprintId) {
  if (!sprintId) return
  console.log(`\n[Checker] Checking Sprint ID: ${sprintId}`)

  if (tracker.hasSprintTransitioned(sprintId)) {
    console.log(`[Checker] Sprint ${sprintId} already transitioned, skipping`)
    return
  }

  // Get all Versions linked to this Sprint
  const sprintVersions = await meegle.getSprintVersions(sprintId)
  if (sprintVersions.length === 0) {
    console.log(`[Checker] Sprint ${sprintId} has no associated Versions`)
    return
  }

  console.log(`[Checker] Sprint ${sprintId} has ${sprintVersions.length} Version(s): ${sprintVersions.map(v => v.name).join(', ')}`)

  // Check if all Versions are past Release PROD
  const checks = await Promise.all(
    sprintVersions.map(async v => {
      const atProd = await meegle.isVersionAtReleaseProd(v.id)
      const pastProd = await meegle.isVersionReleaseProdFinished(v.id)
      const done = atProd || pastProd
      console.log(`  Version "${v.name}" Release PROD: ${done ? '✓ at/past Release PROD' : '✗ not yet'}`)
      return done
    })
  )

  const allVersionsDone = checks.every(Boolean)
  if (!allVersionsDone) {
    console.log(`[Checker] Sprint ${sprintId}: not all Versions past Release PROD yet`)
    return
  }

  console.log(`[Checker] ✓ All Versions done! Advancing Sprint ${sprintId} to Sprint Review...`)

  try {
    await meegle.advanceToNode(sprintId, MEEGLE.SPRINT_TYPE, SPRINT_TARGET_NODE)
    tracker.recordSprintTransition(sprintId)
    console.log(`[Checker] ✓ Sprint ${sprintId} advanced to Sprint Review`)
  } catch (err) {
    console.error(`[Checker] Failed to advance Sprint ${sprintId}:`, err.message)
  }
}

/**
 * Daily reconciliation: check all active Versions at Release PROD
 * and all Sprints whose Versions are complete
 */
async function dailyReconcile() {
  console.log('\n[Checker] === Daily Reconciliation ===')
  // This re-runs the same logic but for ALL recent deployments in the DB
  const deployments = tracker.getAllDeployments()
  const seen = new Set()

  for (const dep of deployments) {
    const key = `${dep.field_key}:${dep.version}`
    if (seen.has(key)) continue
    seen.add(key)

    try {
      const versions = await meegle.findVersionsByServiceField(dep.field_key, dep.version)
      for (const ver of versions) {
        await processVersion(ver)
      }
    } catch (err) {
      console.error(`[Reconcile] Error processing ${dep.field_key}=${dep.version}:`, err.message)
    }
  }

  console.log('[Checker] === Daily Reconciliation Done ===\n')
}

module.exports = { onDeployment, dailyReconcile }
