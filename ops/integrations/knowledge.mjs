import {PGlite} from '@electric-sql/pglite';
import {vector} from '@electric-sql/pglite-pgvector';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

// Offline sparse lexical features. No cloud embeddings, no persistent index.
function features(text){
 const values=Array(1024).fill(0);
 for(const t of text.normalize('NFC').toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu)||[]){
   const h=createHash('sha256').update(t).digest();
   values[h.readUInt16LE(0)%values.length]+=h[2]&1?1:-1;
 }
 if(!values.some(Boolean))throw Error('Empty search input');
 return JSON.stringify(values);
}
const {question,passages}=JSON.parse(readFileSync(0,'utf8'));
const db=await PGlite.create({extensions:{vector}});
try{
 await db.exec('CREATE EXTENSION vector; CREATE TEMP TABLE snippets (id integer, v vector(1024))');
 await db.transaction(async tx=>{
  for(const [i,p] of passages.entries())await tx.query('INSERT INTO snippets VALUES ($1,$2)',[i,features(p)]);
 });
 const r=await db.query('SELECT id,1-(v <=> $1::vector) AS score FROM snippets ORDER BY v <=> $1::vector,id LIMIT 3',[features(question)]);
 console.log(JSON.stringify(r.rows.filter(x=>x.score>0.05)));
}finally{await db.close()}
