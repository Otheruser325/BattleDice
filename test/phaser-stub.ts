class Scene {}

const Phaser = {
  Scene,
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
  Math: {
    Clamp: (value: number, min: number, max: number) => Math.min(max, Math.max(min, value)),
    Between: (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min
  },
  Geom: {
    Rectangle: class Rectangle {
      static Contains() { return false; }
    },
    Line: class Line {}
  },
  Display: {
    Color: {
      HexStringToColor: () => ({ color: 0 })
    }
  },
  GameObjects: {
    Rectangle: class Rectangle {},
    Text: class Text {},
    Container: class Container {},
    Graphics: class Graphics {},
    Image: class Image {}
  }
};

export default Phaser;
