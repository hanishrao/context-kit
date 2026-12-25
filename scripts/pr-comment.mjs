#!/usr/bin/env node
// Post or update the context-kit doctor comment on a pull request.
// Reads markdown from stdin; needs GITHUB_TOKEN + GITHUB_EVENT_PATH + GITHUB_REPOSITORY.
import { readFileSync } from 'node:fs'

const token = process.env.GITHUB_TOKEN
const repo = process.env.GITHUB_REPOSITORY
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
const pr = event.pull_request?.number
const body = readFileSync(0, 'utf8')
if (!token || !repo || !pr) { console.log('context-kit: not a PR event or no token — skipping comment'); process.exit(0) }
const api = `https://api.github.com/repos/${repo}/issues/${pr}/comments`
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' }
const existing = await (await fetch(`${api}?per_page=100`, { headers })).json()
const mine = Array.isArray(existing) ? existing.find(c => c.body?.includes('<!-- context-kit-doctor -->')) : null
const res = mine
  ? await fetch(`https://api.github.com/repos/${repo}/issues/comments/${mine.id}`, { method: 'PATCH', headers, body: JSON.stringify({ body }) })
  : await fetch(api, { method: 'POST', headers, body: JSON.stringify({ body }) })
console.log(`context-kit: doctor comment ${mine ? 'updated' : 'posted'} (${res.status})`)
