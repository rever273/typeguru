// Vite asset suffixes used to bundle the lesson data into the Worker
declare module "*?raw" {
  const text: string;
  export default text;
}
declare module "*?inline" {
  const dataUri: string;
  export default dataUri;
}
