import { z } from 'zod'

const catalog = {
  General: 'Mr.|Mrs.|Miss|Ms.|Master|Sir|Dame|Madam',
  Professional: 'Barr.|Esq.|Engr.|Arch.|Dr.|Pharm.|Surveyor|Surv.|ESV.|QS.|Town Planner|Tpl.|Accountant|Builder|Bldr.|Chief Magistrate|Justice|Hon. Justice|SAN',
  Academic: 'Prof.|Associate Prof.|Dr. (Mrs.)|Prof. (Mrs.)|Emeritus Prof.',
  'Traditional and honorary': 'Chief|High Chief|Otunba|Oloye|Baale|Oba|HRH|HRM|HIM|Olori|Yeye|Yeye Chief|Iyalode|Balogun|Asiwaju|Aare|Bashorun|Jagunmolu|Ashipa|Seriki|Akogun|Lisa|Olisa|Oluwo|Araba|Bobagunwa|Bobajiro|Ajiroba|Ajagunla|Mogaji|Erelu|Iyalaje|Iyaloja|Babaloja|Olorogun',
  Islamic: 'Alhaji|Alhaja|Hajia|Imam|Chief Imam|Sheikh|Mallam|Ustaz|Ustazah|Mufti|Alfa',
  Christian: 'Pastor|Rev.|Rev. Dr.|Rev. Fr.|Very Rev.|Most Rev.|Bishop|Archbishop|Apostle|Evangelist|Prophet|Prophetess|Deacon|Deaconess|Elder|Venerable|Canon|Monsignor|Cardinal|Brother|Sister',
  'Government and diplomatic': 'Hon.|Rt. Hon.|Senator|Ambassador|His Excellency|Her Excellency|Executive Governor|Deputy Governor|Commissioner',
  Military: 'Gen.|Lt. Gen.|Maj. Gen.|Brig. Gen.|Col.|Lt. Col.|Maj.|Capt.|Lt.|2nd Lt.|Admiral|Vice Admiral|Rear Admiral|Commodore|Air Chief Marshal|Air Marshal|Air Vice Marshal|Air Commodore|Group Capt.|Wing Cdr.|Sqn. Ldr.',
  Police: 'IGP|DIG|AIG|CP|DCP|ACP|CSP|SP|DSP|ASP|Inspector',
  'Combined titles': 'Chief Dr.|Chief Engr.|Chief Barr.|Chief Prof.|Otunba Dr.|Otunba Engr.|Otunba Barr.|Alhaji Dr.|Alhaji Engr.|Alhaja Dr.|Barr. (Mrs.)|Engr. (Mrs.)|Chief (Mrs.)|Hon. Dr.|Pastor Dr.',
}

export const noTitle = 'No title'
export const customTitle = 'Other / Custom title'
const common = ['Mr.', 'Mrs.', 'Miss', 'Ms.', 'Dr.', 'Chief', 'Otunba', 'Alhaji', 'Alhaja', 'Prof.', 'Engr.', 'Barr.']
export const titleGroups = [
  { label: 'Options', items: [noTitle, customTitle] },
  { label: 'Common titles', items: common },
  ...Object.entries(catalog).map(([label, entries]) => ({ label, items: entries.split('|') })),
]
export const searchableGroups = titleGroups.filter(group => group.items !== common)
const titles = new Set(titleGroups.slice(2).flatMap(group => group.items))
/** @param {string} value */
export const isCatalogTitle = value => titles.has(value)

const aliases = new Map(Object.entries({
  mr: 'mister', mrs: 'missus', barr: 'barrister', esq: 'esquire', engr: 'engineer', arch: 'architect',
  dr: 'doctor', pharm: 'pharmacist', surv: 'surveyor', esv: 'estate surveyor and valuer', qs: 'quantity surveyor',
  tpl: 'town planner', bldr: 'builder', san: 'senior advocate of nigeria', prof: 'professor',
  hrh: 'his royal highness her royal highness', hrm: 'his royal majesty her royal majesty', him: 'his imperial majesty her imperial majesty',
  rev: 'reverend', fr: 'father', hon: 'honourable', rt: 'right', gen: 'general', lt: 'lieutenant',
  maj: 'major', brig: 'brigadier', col: 'colonel', capt: 'captain', '2nd': 'second', cdr: 'commander',
  sqn: 'squadron', ldr: 'leader', igp: 'inspector general of police', dig: 'deputy inspector general',
  aig: 'assistant inspector general', cp: 'commissioner of police', dcp: 'deputy commissioner of police',
  acp: 'assistant commissioner of police', csp: 'chief superintendent of police', sp: 'superintendent of police',
  dsp: 'deputy superintendent of police', asp: 'assistant superintendent of police',
}))

const normalize = (value = '') => value.toLowerCase().replace(/[.()]/g, '').replace(/[-\s]+/g, ' ').trim()
export function matchesTitle(value = '', query = '') {
  const term = normalize(query).replace('honorable', 'honourable')
  const short = normalize(value)
  const expanded = short.split(' ').map(word => aliases.get(word) ?? word).join(' ')
  const expandedTerm = term.split(' ').map(word => aliases.get(word) ?? word).join(' ')
  return short.includes(term) || expanded.includes(term) || expanded.includes(expandedTerm)
}

export const titleSchema = z.string().trim().normalize().max(40, 'Use at most 40 characters.')
  .refine(value => !value || (/\p{L}/u.test(value) && /^[\p{L}\p{M}\p{N} .,'’()&/‐‑–-]+$/u.test(value)),
    'Use letters, numbers, spaces and standard title punctuation.')

export function titledName(title = '', name = '') {
  const prefix = title.trim()
  let rest = name.trim()
  if (!prefix) return rest
  const count = prefix.split(/\s+/).length
  const words = rest.split(/\s+/)
  while (words.length > count && normalize(words.slice(0, count).join(' ')) === normalize(prefix)) {
    words.splice(0, count)
    rest = words.join(' ')
  }
  return normalize(rest) === normalize(prefix) ? prefix : [prefix, rest].filter(Boolean).join(' ')
}
