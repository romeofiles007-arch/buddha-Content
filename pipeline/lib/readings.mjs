/**
 * คำอ่านสำหรับเสียงพากย์ — ระบบเสียง (VoxCPM / ElevenLabs / Edge …) อ่านคำบาลี ชื่อพระสูตร ชื่อชาดก ชื่อเทวดาผิดบ่อย
 * แทนคำเหล่านี้ด้วยคำสะกดตามเสียง "เฉพาะข้อความที่ส่งไปพากย์" — ซับไตเติลและบทยังใช้ตัวสะกดเดิม
 *
 *  - config/readings.json        พจนานุกรมกลาง แก้เองได้ ใช้ทุกคลิป (ชนะคำอ่านของคลิป)
 *  - projects/<slug>/01_script/readings.json   คำอ่านเฉพาะคลิป ChatGPT ทำให้ก่อนพากย์ (autopilot)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, projectDir } from './config.mjs'

export const GLOBAL_READINGS = join(ROOT, 'config', 'readings.json')
export const clipReadingsFile = (slug) => join(projectDir(slug, 'script'), 'readings.json')

const THAI_ONLY = /^[฀-๿]+$/
const MAX_WORDS = 40

function readWords(file) {
  if (!existsSync(file)) return {}
  try {
    const json = JSON.parse(readFileSync(file, 'utf8'))
    return cleanWords(json.words ?? json)
  } catch (err) {
    console.warn(`อ่านไฟล์คำอ่าน ${file} ไม่ได้: ${err.message}`)
    return {}
  }
}

/** เก็บเฉพาะคู่ คำ → คำอ่าน ที่เป็นอักษรไทยล้วนและต่างจากคำเดิม (คีย์ที่ขึ้นต้น _ คือหมายเหตุ) */
export function cleanWords(words, script = null) {
  const out = {}
  for (const [word, reading] of Object.entries(words ?? {})) {
    if (word.startsWith('_') || typeof reading !== 'string') continue
    const w = word.normalize('NFC').trim()
    const r = reading.normalize('NFC').replace(/[\s\-–·]/g, '')
    if (w.length < 2 || !THAI_ONLY.test(w) || !THAI_ONLY.test(r) || w === r) continue
    if (r.length > w.length * 3 + 6) continue // คำอ่านยาวผิดปกติ = ChatGPT ตอบมั่ว
    if (script && !script.includes(w)) continue // คำที่ไม่มีในบทจริง
    out[w] = r
  }
  return out
}

/** พจนานุกรมกลาง + คำอ่านของคลิป (พจนานุกรมกลางชนะ — ผู้ใช้แก้เองแล้ว) */
export function loadReadings(slug) {
  return { ...(slug ? readWords(clipReadingsFile(slug)) : {}), ...readWords(GLOBAL_READINGS) }
}

/** แทนคำยาวก่อน — "พรหมนิมันตนิกสูตร" ต้องไม่ถูกแทนแค่ "พรหม" ก่อน · ข้อความที่แทนแล้วไม่ถูกแทนซ้ำ */
export function applyReadings(text, words) {
  const keys = Object.keys(words).sort((a, b) => b.length - a.length)
  if (!keys.length) return text
  const pattern = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  return text.normalize('NFC').replace(pattern, (m) => words[m])
}

export function readingsPrompt(script) {
  return `ด้านล่างคือบทพากย์ภาษาไทยที่จะส่งให้ระบบอ่านออกเสียง (TTS) ระบบนี้มักอ่านคำบาลี/สันสกฤต ชื่อพระสูตร ชื่อชาดก ชื่อเทวดา ชื่อบุคคล และศัพท์ธรรมะผิด

งาน: หาคำในบทที่ TTS น่าจะอ่านผิด แล้วเขียนคำอ่านตามที่คนไทยอ่านจริง (ตามหลักการอ่านคำบาลีในภาษาไทย)

กติกา:
- คีย์ต้องเป็นคำที่ปรากฏในบทตรงทุกตัวอักษร (คัดลอกจากบท) และเป็นทั้งคำ ไม่ตัดครึ่งคำ
- คำอ่านเขียนด้วยอักษรไทยสะกดตามเสียงแบบที่อ่านได้ทางเดียว ไม่มีขีด ไม่มีเว้นวรรค
  ตัวอย่าง: "อัมพัฏฐ" → "อำพัดถะ", "โอตตัปปะ" → "โอดตับปะ", "สติปัฏฐาน" → "สะติปัดถาน"
- ไม่ต้องใส่คำไทยทั่วไปที่อ่านได้อยู่แล้ว
- ไม่เกิน ${MAX_WORDS} คำ ถ้าไม่มีคำที่ต้องแก้ ให้ตอบ {}

ตอบเป็น JSON object รูปแบบ {"คำในบท": "คำอ่าน"} เท่านั้น ไม่ต้องอธิบาย

บท:
${script}`
}

export function parseReadings(text, script) {
  const raw = String(text).match(/\{[\s\S]*\}/)?.[0]
  if (!raw) throw new Error('ไม่พบ JSON คำอ่านในคำตอบ')
  const words = cleanWords(JSON.parse(raw), script.normalize('NFC'))
  return Object.fromEntries(Object.entries(words).slice(0, MAX_WORDS))
}

export function saveClipReadings(slug, words) {
  writeFileSync(clipReadingsFile(slug), JSON.stringify({ _note: 'คำอ่านที่ส่งไปพากย์แทนคำเดิม (ChatGPT ทำให้ก่อนพากย์) · แก้แล้วกดทำเสียงใหม่ได้', words }, null, 2) + '\n')
}
