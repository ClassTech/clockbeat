const {rng}=require('./sim.js');
// Clocks heard through wood or from inside the case, faint, echoing, in a room with rumble, hum, speech and knocks.
// tick types: [freq, decay s]; case echo; coloured room noise
const TY={bright:[2600,.004],sharp:[6500,.002],thump:[380,.014],wood:[900,.009]};
function sim2(o){const sr=48000,n=sr*o.secs,x=new Float32Array(n),R=rng(o.seed),G=()=>Math.sqrt(-2*Math.log(1-R()))*Math.cos(6.2832*R()),P=7200/o.bph,[f,d]=TY[o.type]||[1,1];
 const click=(at,a,f,d)=>{const i0=Math.ceil(at*sr);for(let i=Math.max(0,i0);i<Math.min(n,i0+sr*d*7);i++){const t=i/sr-at;x[i]+=a*Math.exp(-t/d)*(Math.sin(6.2832*f*t)+.5*Math.sin(6.2832*f*1.7*t+1)+.4*G())}};
 if(o.loud)for(let t=R()*P;t<o.secs;t+=P){[[t,1,1],[t+o.split*P,.75,.85]].forEach(([at,a,m])=>{at+=G()*(o.wander||.0008);a*=o.loud*(1+.15*G());click(at,a,f*m,d);click(at+.018,a*.6,f*1.3*m,d);})}
 if(o.echo){for(const [dl,g] of [[.0031,.6],[.0053,.55],[.0079,.5]]){const D=dl*sr|0;for(let i=D;i<n;i++)x[i]+=g*x[i-D]}}
 let p1=0,p2=0,lp=0;const N=o.noise===undefined?.002:o.noise;
 for(let i=0;i<n;i++){const w=G();p1=.997*p1+.03*w;p2=.96*p2+.12*w;lp+=.01*(G()-lp);x[i]+=N*(.35*w+p1*2+p2+lp*10)+(o.hum||0)*(Math.sin(6.2832*120*i/sr)+.5*Math.sin(6.2832*360*i/sr))*(1+.3*Math.sin(6.2832*1.7*i/sr))}
 if(o.talk)for(let at=R()*.3;at<o.secs;at+=.12+.25*R()+(R()<.12?.8*R():0)){const len=.08+.12*R(),f=120+60*R(),a=o.talk*(.4+R()),fm=500+1800*R();for(let i=at*sr|0;i<Math.min(n,(at+len)*sr);i++){const u=(i/sr-at)/len;x[i]+=a*Math.sin(Math.PI*u)*(Math.sin(6.2832*fm*i/sr+3*Math.sin(6.2832*f*i/sr))+.6*Math.sin(6.2832*f*i/sr)+.4*G())}}
 for(let i=0;i<(o.bangs||0)*o.secs;i++)click(R()*o.secs,o.bang||.05,200+3000*R(),.005+.02*R());
 return x}
module.exports={sim2,TY};
