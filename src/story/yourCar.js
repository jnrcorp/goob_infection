import { DrivableCar } from '../world/drivableCar.js';

// Your car, parked in the Goob Co. lot. Nothing to do with it in chapter 1;
// chapter 2's launch borrows it for the drive to the launch site (see
// launch.js), through `carStory`.

// A free stall in the north row, clear of the crowd in the finale.
const PARKED = { x: 27.8, z: -5.5, heading: Math.PI };

export class YourCar {
  constructor({ ctx, hud }) {
    this.hud = hud;
    this.car = new DrivableCar(ctx, { x: PARKED.x, z: PARKED.z, heading: PARKED.heading, paint: 'paintBlue' });
    this.car.label = () => this.carStory?.label ?? 'Your car';
    this.car.onUse = () => this.carStory?.use();
    // A story beat can borrow the car: { label, use() } (see launch.js).
    this.carStory = null;
  }

  // Out of the car and back in its stall (a new game, a checkpoint, the ending).
  park() {
    if (this.car.driver) this.car.exit();
    this.car.place(PARKED.x, PARKED.z, PARKED.heading);
  }

  update(dt, input, active) {
    // E gets you out of the car when it's (nearly) stopped.
    if (this.car.driver && active && input.wasPressed('KeyE') && Math.abs(this.car.speed) < 1) this.car.exit();
  }
}
