require('dotenv').config()
const express = require('express')
const cron = require('node-cron')
const { parseDeploymentEvent } = require('./src/larkHandler')
const { recordDeployment } = require('./src/deploymentTracker')
const { onDeployment, dailyReconcile } = require('./src/checker')

const app = express()
app.use(express.json())

// ─── Lark Webhook Endpoint ────────────────────────────────────────────────────
app.post('/lark-webhook', async (req, res) => {
  const body = req.body
  console.log('[Server] Received Lark event:', JSON.stringify(body).slice(0, 200))

  // Handle Lark URL verification challenge
  const parsed = parseDeploymentEvent(body)
  if (parsed?.challenge) {
    console.log('[Server] Responding to Lark challenge')
    return res.json({ challenge: parsed.challenge })
  }

  if (!parsed) {
    return res.json({ ok: true }) // Not a deployment event, ignore
  }

  const { rolloutName, version, fieldKey } = parsed
  console.log(`[Server] Deployment event: ${rolloutName} v${version} → field ${fieldKey}`)

  // Respond immediately (Lark requires fast response)
  res.json({ ok: true })

  // Process async (don't block response)
  setImmediate(async () => {
    try {
      recordDeployment(rolloutName, fieldKey, version)
      await onDeployment(rolloutName, fieldKey, version)
    } catch (err) {
      console.error('[Server] Error processing deployment:', err.message)
    }
  })
})

// ─── Health Check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }))

// ─── Manual Trigger (for testing) ─────────────────────────────────────────────
app.post('/trigger', async (req, res) => {
  const { rolloutName, version } = req.body
  if (!rolloutName || !version) {
    return res.status(400).json({ error: 'rolloutName and version required' })
  }

  const { ROLLOUT_TO_FIELD } = require('./src/config')
  const fieldKey = ROLLOUT_TO_FIELD[rolloutName]
  if (!fieldKey) {
    return res.status(400).json({ error: `Unknown rollout: ${rolloutName}` })
  }

  res.json({ ok: true, message: `Processing ${rolloutName} v${version}...` })

  setImmediate(async () => {
    try {
      recordDeployment(rolloutName, fieldKey, version)
      await onDeployment(rolloutName, fieldKey, version)
    } catch (err) {
      console.error('[Trigger] Error:', err.message)
    }
  })
})

// ─── Daily Cron: 11:30 PM ─────────────────────────────────────────────────────
cron.schedule('30 23 * * *', async () => {
  console.log('[Cron] Running daily reconciliation at 11:30 PM...')
  try {
    await dailyReconcile()
  } catch (err) {
    console.error('[Cron] Error:', err.message)
  }
}, { timezone: 'Asia/Kuala_Lumpur' })

// ─── Start Server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`[Server] Running on port ${PORT}`)
  console.log(`[Server] Lark webhook URL: http://<your-domain>:${PORT}/lark-webhook`)
  console.log('[Server] Daily reconciliation: 11:30 PM (Asia/Kuala_Lumpur)')
})
