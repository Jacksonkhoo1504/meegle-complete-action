const { ROLLOUT_TO_FIELD } = require('./config')

/**
 * Parse a Lark event payload and extract deployment info
 * Returns { rolloutName, version, fieldKey } or null if not a deployment event
 */
function parseDeploymentEvent(body) {
  // Handle Lark URL verification challenge
  if (body.challenge) return { challenge: body.challenge }

  const eventType = body.header?.event_type || body.event?.header?.event_type
  if (eventType !== 'im.message.receive_v1') return null

  const message = body.event?.message
  if (!message) return null

  // Extract text content from post or text message
  let fullText = ''
  try {
    const content = JSON.parse(message.content || '{}')
    if (message.message_type === 'post') {
      // Rich text post: content = { zh_cn: { title, content: [[{tag, text}]] } }
      const lang = content.zh_cn || content.en_us || Object.values(content)[0] || {}
      const title = lang.title || ''
      const bodyLines = (lang.content || []).flat().map(el => el.text || '').join(' ')
      fullText = `${title} ${bodyLines}`
    } else if (message.message_type === 'text') {
      fullText = content.text || ''
    } else {
      fullText = JSON.stringify(content)
    }
  } catch {
    fullText = message.content || ''
  }

  return extractDeploymentInfo(fullText)
}

/**
 * Extract rollout name and version from raw message text
 * Handles format: "Rollout player-rollout has been deployed to production"
 * and image path: "fpms-nt-auth-player:1.0.56_master__..."
 */
function extractDeploymentInfo(text) {
  // Match rollout name from title pattern (only "has been deployed" = production release)
  // Blue-green deployment messages ("is in blue-green deployment") are ignored
  const rolloutMatch = text.match(/Rollout\s+([\w-]+)\s+has\s+been\s+deployed/i)
  if (!rolloutMatch) return null

  const rolloutName = rolloutMatch[1].toLowerCase()

  // Map rollout name to field key
  const fieldKey = ROLLOUT_TO_FIELD[rolloutName]
  if (!fieldKey) {
    console.log(`[Lark] Unknown rollout: "${rolloutName}" — no field mapping found`)
    return null
  }

  // Extract version number from image path (e.g., fpms-nt-auth-player:1.0.56_master)
  // Also handles suffixed versions like "3.2.103u"
  const versionMatch = text.match(/:(\d+\.\d+\.\d+[a-zA-Z]?)[\._\s]/)
  if (!versionMatch) {
    console.log(`[Lark] Could not extract version from message: "${text.slice(0, 100)}"`)
    return null
  }

  const version = versionMatch[1]
  return { rolloutName, version, fieldKey }
}

module.exports = { parseDeploymentEvent, extractDeploymentInfo }
