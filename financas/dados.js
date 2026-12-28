// Onde os dados moram. No Claude: banco do artefato, sincronizado entre iPhone e PC.
// Fora dele (site instalado na tela de início): só neste aparelho.
const COL = 'itens'
const CHAVE = 'financas'
const TIPOS = [
  'conta',
  'cartao',
  'mov',
  'serie',
  'emprestimo',
  'pagfat',
  'transf',
  'meta',
  'config',
]
export const noClaude = !!window.claude?.use

let db = null
let docs = new Map()
let pronto = false
let avisar = () => {}

export function lista() {
  return [
    ...docs.values(),
  ]
}
export const pega = id => docs.get(id)
export const estaPronto = () => pronto
export const novoId = () => crypto.randomUUID()

export async function iniciar(aoMudar) {
  avisar = aoMudar
  if (!noClaude) {
    const ler = () => {
      try {
        docs = new Map(JSON.parse(localStorage.getItem(CHAVE) || '[]').map(d => [d.id, d]))
        pronto = true
        avisar({})
      }
      catch { avisar({ erro: 'Este navegador não deixou ler os dados salvos.' }) }
    }
    ler()
    addEventListener('storage', e => e.key === CHAVE && ler())
    navigator.storage?.persist?.()
    return
  }
  const demora = setTimeout(() => !pronto && avisar({ erro: 'Está demorando para abrir seus dados. Confira a internet; a tela atualiza sozinha.' }), 12000)
  db = await window.claude.use('db')
  if (!db) {
    clearTimeout(demora)
    avisar({ erro: 'Não consegui abrir seus dados. Entre na sua conta do Claude e abra o painel de novo.' })
    return
  }
  db.collection(COL).onSnapshot((snap) => {
    docs = new Map(snap.docs.map(d => [
      d.id,
      {
        ...d.data(),
        id: d.id,
      },
    ]))
    // Cópia em cache serve para mostrar, nunca para gravar por cima.
    if (!snap.metadata.fromCache) {
      pronto = true
      clearTimeout(demora)
    }
    avisar({})
  }, () => {
    pronto = false
    clearTimeout(demora)
    avisar({ erro: 'A conexão com seus dados caiu. Feche e abra o painel de novo.' })
  })
}

/** Grava e apaga de uma vez. Devolve a função que desfaz. */
export async function gravar(novos, apagar = []) {
  if (!pronto)
    throw new Error('Seus dados ainda não abriram. Espere um instante e tente de novo.')
  const limpos = novos.map(d => JSON.parse(JSON.stringify(d)))
  const ids = [
    ...limpos.map(d => d.id),
    ...apagar,
  ]
  const antes = ids.map(id => [
    id,
    docs.get(id),
  ])
  try {
    if (db) {
      await Promise.all([
        ...limpos.map(d => db.doc(`${COL}/${d.id}`).set(d)),
        ...apagar.map(id => db.doc(`${COL}/${id}`).delete()),
      ])
    }
    else {
      const copia = new Map(docs)
      limpos.forEach(d => copia.set(d.id, d))
      apagar.forEach(id => copia.delete(id))
      localStorage.setItem(CHAVE, JSON.stringify([
        ...copia.values(),
      ]))
      docs = copia
      avisar({})
    }
  }
  catch (e) {
    throw new Error(e?.code === 'quota_exceeded'
      ? 'O espaço de dados acabou.'
      : 'Não consegui salvar. Confira a internet e tente de novo.')
  }
  return () => gravar(antes.filter(a => a[1]).map(a => a[1]), antes.filter(a => !a[1]).map(a => a[0]))
}

export function copia() {
  return JSON.stringify({
    app: 'financas',
    itens: lista(),
  }, null, 1)
}
export function lerCopia(texto) {
  const itens = JSON.parse(texto)?.itens
  if (!Array.isArray(itens) || !itens.every(d => TIPOS.includes(d?.k) && /^[\w-]{1,80}$/.test(d.id)))
    throw new Error('Este arquivo não é uma cópia do painel.')
  return itens
}
