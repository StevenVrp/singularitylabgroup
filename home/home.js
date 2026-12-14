(() => {
  const views = [
    ['singularity.webp',85,'nearly edge-on'],
    ['singularity-2.webp',60,'at an angle'],
    ['singularity-3.webp',16,'from above']
  ];
  const disk = document.querySelector('#disk');
  let selected = 0;
  document.querySelectorAll('.views button').forEach((btn, index) => {
    btn.onclick = () => {
      selected = (selected + (index ? 1 : -1) + views.length) % views.length;
      const [file, degrees, angle] = views[selected];
      disk.src = '/visuals/' + file;
      disk.alt = 'A glowing disk of gas seen ' + angle + ' around a black hole';
      document.querySelector('#angle').textContent = 'Black hole · ' + degrees + '°';
    };
  });
  // Draw the two illustrations at twice the display resolution.
  const wave = document.querySelector('.wave canvas').getContext('2d');
  for (let i=0; i<85; i++) {
    wave.strokeStyle = 'hsl('+(157+i*.53)+' 81% 30% / .72)';
    wave.lineWidth = 1.65;
    wave.beginPath();
    for(let x=0;x<=842;x+=3) wave.lineTo(x, 197 + i*1.35 + (128-0.65*i)*Math.sin(x*.011+i*.044));
    wave.stroke();
  }
  const sky = document.querySelector('.relativity canvas').getContext('2d');
  sky.globalCompositeOperation = 'lighter';
  let seed = 12;
  const rand = () => (seed = seed*16807%2147483647)/2147483647;
  for (let i=0; i<1800; i++) {
    const a=rand()*Math.PI*2, r=12+rand()**2*550;
    const line= r*(.02+rand()**4*.62);
    sky.strokeStyle = 'hsla('+(195+rand()*105)+',90%,74%,'+rand()*.7+')';
    sky.lineWidth=rand()*3;
    sky.beginPath();
    sky.moveTo(420+r*Math.cos(a),270+r*Math.sin(a)*.56);
    sky.lineTo(420+(r+line)*Math.cos(a),270+(r+line)*Math.sin(a)*.56);
    sky.stroke();
  }
  function revealTeam() {
    if (location.hash === '#members') document.querySelector('#members').open = true;
  }
  revealTeam();
  addEventListener('hashchange', revealTeam);
})();
