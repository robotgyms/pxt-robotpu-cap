# General Object Following with CogniCap

## Goal

Make Robot PU follow a chosen CogniCap object and stop at a target distance.

## How it works

This program is the same logic as `robotPuCap.followObject()`, written out so every step can be tweaked:

1. `robotPuCap.startCogniCap()` starts the camera.
2. `robotPuCap.enableDetections([...])` turns off the other detectors so the ESP32-S3 only runs the one you want to follow.
3. When the object is visible, `objectYaw(...)` gives the horizontal angle, `objectPitch(...)` gives the vertical angle, and `objectX(...)`/`objectY(...)` give the ground-plane position; the true slant distance is `sqrt(x² + y²)`, which is what `followObject` uses (`objectY` alone under-reads off-axis objects).
4. `smoothYaw` and `smoothPitch` are filtered with `0.9 * old + 0.1 * new`; `followTurn` is filtered with `0.8 * old + 0.2 * new`.
5. `followSpeed` is the difference between `followDistance` and `distance`, clamped to `-6..6`.
6. `followTurn` is the clamped `smoothYaw * turnGain`, smoothed with `0.8 * old + 0.2 * new`.
7. Lost for up to half of `lostTimeout`: the previous speed/turn are held unchanged — a brief follow-through so flickering detections don't jerk the robot.
8. Lost between half and `lostTimeout`: `followSpeed`, `followTurn`, and the smoothed angles decay by the `decay` multiplier.
9. Lost between `lostTimeout` and `2 * lostTimeout`: the robot backs up (`followSpeed = -4`) to try to reacquire the object.
10. Every lost phase also runs `sonarScan()` + `setExploreParam(false)` — that keeps the sonar point-cloud and smoothed explore parameters warm so the search below doesn't start cold.
11. Lost between `2 *` and `3 * lostTimeout`: `explore(false)` runs push mode — it steers *into* obstacles, so if the ball is in front the robot shoves it. After `3 * lostTimeout` it switches to `explore(true)`, normal obstacle-avoiding wander. Both return early — calling `walk()` there would fight the explore gait every tick. `followDistance` reports `10000` while searching: a far reading drives callers forward, where `0` would read as "overshot".
12. `robotPuPro.setServoTrim(HeadPitch, smoothPitch + 10)` tilts the head so the object's pitch stays centred — the `+10` keeps the camera angled slightly downward toward objects on the floor. Only the body handles yaw (`followTurn`); the head never chases horizontal angle, so the measured yaw keeps the full error that drives the turn.
13. `robotPuPro.walk(followSpeed, followTurn)` moves the robot. To scan while searching, uncomment the `searchForObject(...)` line in the loop.

Don't run `headTrackObject` at the same time — it writes to the same head servos every tick, and two feedback loops correcting the same error over-compensate and lose the object.

The robot stops roughly `distance` millimetres from the object. A larger `distance` stops farther away; a smaller `distance` lets it get closer.

## Blocks used

- `start CogniCap`
- `enableDetections`
- `object detected`
- `object yaw`
- `object pitch`
- `object x`
- `object y`
- `sonar scan`
- `update explore parameters, avoid obstacles %avoidObstacles`
- `left eye bright`
- `right eye bright`
- `set servo trim`
- `walk`
- `explore`

## Example

```typescript
let followTurn = 0
let followSpeed = 0
let smoothPitch = 0
let smoothYaw = 0
let pitch = 0
let yaw = 0
let followDistance = 0
let lostT = 0
let followLastTime = 0
let now = 0
let distance = 150
let speedGain = 0.6
let turnGain = 0.15
let decay = 0.99
let lostTimeout = 5000
robotPuCap.startCogniCap()
robotPuCap.enableDetections([robotPuCap.CapObject.Ball])
robotPuPro.setServoTrim(0, 0)
robotPuPro.setServoTrim(1, 0)
robotPuPro.setServoTrim(2, 5)
robotPuPro.setServoTrim(3, 0)
robotPuPro.setServoTrim(4, -9)
robotPuPro.setServoTrim(5, 0)
basic.forever(function () {
    now = input.runningTime()
    lostT = now - followLastTime
    // robotPuCap.searchForObject(robotPuCap.CapObject.Ball)
    if (robotPuCap.objectDetected(robotPuCap.CapObject.Ball)) {
        followLastTime = now
        yaw = robotPuCap.objectYaw(robotPuCap.CapObject.Ball)
        pitch = robotPuCap.objectPitch(robotPuCap.CapObject.Ball)
        smoothYaw = 0.9 * smoothYaw + 0.1 * yaw
        smoothPitch = 0.9 * smoothPitch + 0.1 * pitch
        robotPuPro.leftEyeBright(0.01)
        robotPuPro.rightEyeBright(0.01)
        followDistance = Math.round(Math.sqrt(
            robotPuCap.objectX(robotPuCap.CapObject.Ball) * robotPuCap.objectX(robotPuCap.CapObject.Ball) +
            robotPuCap.objectY(robotPuCap.CapObject.Ball) * robotPuCap.objectY(robotPuCap.CapObject.Ball)))
        followSpeed = Math.max(-6, Math.min(6, (followDistance - distance) * speedGain))
        followTurn = 0.8 * followTurn + 0.2 * Math.max(-1, Math.min(1, smoothYaw * turnGain))
    } else if (lostT < lostTimeout * 0.5) {
        // hold previous speed/turn — brief follow-through for flickery detections
        robotPuPro.sonarScan()
        robotPuPro.setExploreParam(false)
    } else if (lostT < lostTimeout) {
        smoothYaw = smoothYaw * decay
        smoothPitch = smoothPitch * decay
        followSpeed = followSpeed * decay
        followTurn = followTurn * decay
        robotPuPro.sonarScan()
        robotPuPro.setExploreParam(false)
    } else if (lostT < 2.0 * lostTimeout) {
        // back up, hopefuly to find the object again
        followSpeed = -4
        robotPuPro.sonarScan()
        robotPuPro.setExploreParam(false)
    } else {
        // long gone: push-mode explore (shoves the ball) until 3x lostTimeout,
        // then normal obstacle-avoiding wander. Return early — a walk() call
        // here would fight the explore gait every tick.
        followSpeed = 0
        followTurn = 0
        followDistance = 10000
        robotPuPro.explore(lostT >= 3.0 * lostTimeout)
        return
    }
    // serial.writeLine("headTrim:" + smoothPitch * 0.1)
    robotPuPro.setServoTrim(robotPuPro.ServoJoint.HeadPitch, smoothPitch + 10)
    robotPuPro.walk(followSpeed, followTurn)
    basic.pause(20)
})
```

Replace `CapObject.Ball` with `CapObject.Face` or `CapObject.Goal` to follow a different object.

## Tuning

- `distance` (150 in the example) is the target stop distance in mm.
- `speedGain` (0.6) controls how fast the robot moves toward the object. It must be between 0.001 and 2.
- `turnGain` (0.15) controls how sharply it turns to keep the object centred. It must be between -1 and 1; positive steers toward the object, negative steers away. Lower it if the robot wobbles.
- `decay` (0.99) is the follow-through multiplier while the object is briefly out of view. It must be between 0.001 and 1. Closer to 1 keeps the robot moving longer; closer to 0 stops it sooner.
- `lostTimeout` (5000) sets the recovery ladder: hold → decay → back up → push-mode explore → wander.
- `0.9`/`0.1` yaw/pitch smoothing: give the `old` value more weight for smoother, slower motion; give the `new` value more weight for faster, jitterier motion.
- `0.8`/`0.2` `followTurn` smoothing: same idea for the turn command.
- To scan while searching for the object, you can uncomment the `searchForObject(...)` line in the loop, or rely on the `explore` fallback after `2 * lostTimeout`.
