// fzstd 0.1.1, MIT. Reverse the per-field transforms in backend/adaptive.py.
importScripts('vendor/fzstd.js')
onmessage=({data:{id,blob,shape}})=>{
  try{
    const [fields,frames,h,w]=shape,n=frames*h*w
    if(!shape.every(x=>Number.isSafeInteger(x)&&x>0)||fields*n>120000000)throw Error('Bentuk grid')
    const out=new Int16Array(fields*n),view=new DataView(blob)
    let pos=0
    for(let f=0;f<fields;f++){
      const kind=view.getUint8(pos),size=view.getUint32(pos+1,true)
      pos+=5
      if(kind>7||!size||pos+size>blob.byteLength)throw Error('Blok rusak')
      const stride=Math.ceil(n/8),len=kind>=6?16*stride:2*n
      const raw=fzstd.decompress(new Uint8Array(blob,pos,size))
      if(raw.length!==len)throw Error('Panjang blok')
      pos+=size
      const a=out.subarray(f*n,(f+1)*n)
      for(let i=0;i<n;i++){
        let v=0
        if(kind>=6){
          for(let b=0;b<16;b++)v|=((raw[b*stride+(i>>3)]>>(i&7))&1)<<b
        }else v=kind===0?raw[i*2]|raw[i*2+1]<<8:raw[i]|raw[i+n]<<8
        a[i]=kind<2?v:(v>>>1)^-(v&1)
      }
      if([3,5,6,7].includes(kind))for(let i=w;i<n;i++)if(i%(w*h)>=w)a[i]+=a[i-w]
      if([2,3,5,6,7].includes(kind))for(let i=1;i<n;i++)if(i%w)a[i]+=a[i-1]
      if([4,5,7].includes(kind))for(let i=w*h;i<n;i++)a[i]+=a[i-w*h]
    }
    if(pos!==blob.byteLength)throw Error('Sisa data')
    postMessage({id,buf:out.buffer},[out.buffer])
  }catch(e){postMessage({id,error:e.message})}
}
