// All three companions follow the public platform port. High ports wrap below it.
export function serviceEndpoints(platform = globalThis.location) {
  const port = Number(platform ? platform.port || 80 : 8096);
  const course = port <= 54863 ? port + 10672 : port - 10672;
  const hostname = platform?.hostname || '127.0.0.1';
  const host = hostname.includes(':') && !hostname.startsWith('[') ? '[' + hostname + ']' : hostname;
  const origin = 'http://' + host + ':';
  return { course: origin + course, navigation: origin + (course - 1), tracking: origin + (course - 22) };
}
