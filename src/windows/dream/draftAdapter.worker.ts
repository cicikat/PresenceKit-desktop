// The only worker entry point. No plug-in source or host authority crosses this boundary.
self.onmessage = ({data}: MessageEvent<{label:string;value:string}[]>) => {
  self.postMessage({action:'fill',text:data.map(({label,value}) => label + ' · ' + value).join('\n')});
};

export {};
