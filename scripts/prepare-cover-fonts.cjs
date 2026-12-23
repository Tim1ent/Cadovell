// Optional asset refresh: npm ci --prefix scripts/ocr-assets --ignore-scripts, then node scripts/prepare-cover-fonts.cjs
const fs=require('node:fs'),path=require('node:path')
const root='scripts/ocr-assets/node_modules', dest='public/cover-fonts'
fs.mkdirSync(dest,{recursive:true})
function copy(from,to=path.basename(from)){fs.copyFileSync(path.join(root,from),path.join(dest,to))}
for(const f of ['worker.min.js','worker.min.js.LICENSE.txt','tesseract.esm.min.js','tesseract.min.js.LICENSE.txt'])copy('tesseract.js/dist/'+f)
copy('tesseract.js/LICENSE.md','tesseract-license.txt')
copy('tesseract.js-core/LICENSE','core-license.txt')
for(const core of ['lstm','simd-lstm'])copy('tesseract.js-core/tesseract-core-'+core+'.wasm.js')
for(const l of ['eng','chi_sim'])copy('@tesseract.js-data/'+l+'/4.0.0_best_int/'+l+'.traineddata.gz')
for(const spec of ['poppins-800-italic','raleway-100-normal','caveat-500-normal','mansalva-400-normal','gochi-hand-400-normal','great-vibes-400-normal','oswald-700-normal']){
  const [,f,w,s]=spec.match(/(.+)-(\d+)-(normal|italic)/)
  copy('@fontsource/'+f+'/files/'+f+'-latin-'+w+'-'+s+'.woff2',f+'.woff2')
  copy('@fontsource/'+f+'/LICENSE',f+'-license.txt')
}
for(const file of ['ch_PP-OCRv4_det_infer.onnx','ch_PP-OCRv4_rec_infer.onnx','ppocr_keys_v1.txt'])copy('@gutenye/ocr-models/assets/'+file)
for(const file of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])fs.copyFileSync('node_modules/onnxruntime-web/dist/'+file,dest+'/'+file)
