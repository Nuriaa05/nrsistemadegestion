import { bootstrap } from "./main";

void bootstrap({ allowLocal: true }).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
