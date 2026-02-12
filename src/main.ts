import "./styles/global.css";
import { AppController } from "./app/appController";

const app = new AppController();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app.destroy();
  });
}
