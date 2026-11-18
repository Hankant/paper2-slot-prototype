if (new URLSearchParams(location.search).get('practice') === 'continuous') {
  void import('./continuous-practice.js');
} else {
  void import('../bootstrap-immersive.js');
}
export {};
