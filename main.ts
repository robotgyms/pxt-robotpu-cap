/**
 * CogniCap add-on for Robot PU.
 * Adds ESP32-S3 based AI vision, voice control, Q-table RL, and high-level tracking/soccer helpers.
 */
//% weight=100 color=#9e2896 icon="\uf06e"
//% block="CogniCap"
//% groups='["Events", "Setup", "Vision", "Voice", "Action", "AI", "I2C Callbacks"]'
//% helpUrl="https://robotgyms.com/pu/cognicap"
namespace robotPuCap {
    // ------------------------------------------------------------------
    // Serial diagnostics gate
    //
    // serial.writeLine parks its fiber forever once the USB TX buffer
    // fills and no host is draining — on an untethered robot that is a
    // freeze, and in a watchdog/recovery path it kills the recovery too.
    // All extension prints go through debugLog, off unless enabled.
    let serialDebugEnabled = false;

    /**
     * Turn diagnostic serial output on or off.
     * Off by default; messages print only while debugging.
     */
    //% blockId=robotpucap_serial_debug block="serial debug messages %enabled"
    //% group="Advanced"
    //% enabled.defl=true
    //% weight=48
    export function setSerialDebug(enabled: boolean): void {
        serialDebugEnabled = enabled;
    }

    function debugLog(msg: string): void {
        if (serialDebugEnabled) serial.writeLine(msg);
    }

    // Reboot-reason mark for the LED boot display — requires a pxt-robotpu
    // release that provides markRebootReason (GPREGRET survives the reset).
    function markRebootReason(code: number): void {
        robotPuPro.markRebootReason(code);
    }

    // I2C addresses
    const MUX_ADDR = 112;   // 0x70
    const ESP32_ADDR = 66;  // 0x42
    const SIZE = 18;
    const PROTO_VER = 1;    // packet byte 1 always carries this version

    // Message type segments
    const EVT_IDLE = 0x00;        // 0x00-0x0F status / action / device
    const EVT_ACTION = 0x01;
    const EVT_WIFI = 0x02;
    const EVT_WEBSITE = 0x03;
    const EVT_CAMERA = 0x04;
    const EVT_POWER = 0x04;
    const EVT_ROBOT = 0x05;
    const EVT_VOICE = 0x10;       // 0x10-0x1F voice / audio
    const EVT_WAKE = 0x11;
    const EVT_SENTIMENT = 0x12;
    const EVT_FACE = 0x20;        // 0x20-0xFF vision / detection
    const EVT_SOCCER_BALL = 0x21;
    const EVT_SOCCER_GOAL = 0x22;
    const EVT_QR = 0x23;
    const EVT_QR_TEXT = 0x24;   // QR decoded-text chunk packets

    // Packet flags
    const VALID = 1 << 0;
    const STALE = 1 << 1;
    const CAPTURE = 1 << 2;
    const WEB = 1 << 3;
    const SLEEP = 1 << 4;

    // Service enable protocol
    const CMD_SERVICE_ENABLE = 8;
    const SVC_OFF = 0;
    const SVC_ON = 1;
    const SVC_ERR = 2;
    const KNOWN_SERVICES = [EVT_WIFI, EVT_CAMERA, EVT_VOICE, EVT_SENTIMENT, EVT_FACE, EVT_SOCCER_BALL, EVT_SOCCER_GOAL, EVT_QR];

    // Packet parsing helpers
    function i16(buf: Buffer, offset: number): number {
        let v = buf[offset] | (buf[offset + 1] << 8);
        return v >= 32768 ? v - 65536 : v;
    }
    function u16(buf: Buffer, offset: number): number {
        return buf[offset] | (buf[offset + 1] << 8);
    }
    function i8(v: number): number {
        return v >= 128 ? v - 256 : v;
    }
    function clamp(v: number, lo: number, hi: number): number {
        return Math.min(hi, Math.max(lo, v));
    }

    /**
     * CogniCap detection objects.
     */
    export enum CapObject {
        //% block="face"
        Face = EVT_FACE,
        //% block="soccer ball"
        Ball = EVT_SOCCER_BALL,
        //% block="soccer goal"
        Goal = EVT_SOCCER_GOAL,
        //% block="QR code"
        Qr = EVT_QR
    }

    /**
     * High-level actions the robot can learn.
     */
    export enum QAction {
        //% block="rest"
        Rest = 0,
        //% block="walk"
        Walk = 1,
        //% block="turn left"
        TurnLeft = 2,
        //% block="turn right"
        TurnRight = 3,
        //% block="dance"
        Dance = 4,
        //% block="kick"
        Kick = 5,
        //% block="search"
        Search = 6,
        //% block="approach"
        Approach = 7
    }

    /**
     * Voice / action tokens issued by the ESP32-S3.
     */
    export enum VoiceAction {
        //% block="rest"
        Rest = 1,
        //% block="go"
        Go = 2,
        //% block="back"
        Back = 3,
        //% block="stop"
        Stop = 4,
        //% block="jump"
        Jump = 5,
        //% block="kick"
        Kick = 6,
        //% block="sing"
        Sing = 7,
        //% block="talk"
        Talk = 8,
        //% block="dance"
        Dance = 9,
        //% block="left"
        Left = 10,
        //% block="right"
        Right = 11,
        //% block="straight"
        Straight = 12,
        //% block="wake up"
        Wakeup = 13,
        //% block="walk"
        Walk = 14,
        //% block="walk backward"
        WalkBackward = 15,
        //% block="turn left"
        TurnLeft = 16,
        //% block="turn right"
        TurnRight = 17,
        //% block="explore"
        Explore = 18,
        //% block="sit"
        Sit = 19,
        //% block="stand"
        Stand = 20,
        //% block="laugh"
        Laugh = 21,
        //% block="cry"
        Cry = 22,
        //% block="scream"
        Scream = 23,
        //% block="funny"
        Funny = 24,
        //% block="blink"
        Blink = 25,
        //% block="greet"
        Greet = 26,
        //% block="drive"
        Drive = 27,
        //% block="calibrate"
        Calibrate = 28,
        //% block="duck"
        Duck = 29,
        //% block="attention"
        Attention = 30,
        //% block="record"
        Record = 32,
        //% block="video"
        Video = 33,
        //% block="photo"
        Photo = 34,
        //% block="step left"
        StepLeft = 35,
        //% block="step right"
        StepRight = 36,
        //% block="bye bye"
        ByeBye = 45
    }

    /**
     * Sentiment / feedback tokens issued by the ESP32-S3.
     * These do not map to robot actions; they update the personality Q-table.
     */
    export enum Sentiment {
        //% block="no"
        No = 0,
        //% block="bad"
        Bad = 1,
        //% block="okay"
        Okay = 2,
        //% block="good"
        Good = 3,
        //% block="great"
        Great = 4,
        //% block="excellent"
        Excellent = 5
    }

    class CogniCapPacket {
        type: number;
        ver: number;
        seq: number;
        flags: number;
        count: number;
        score: number;
        x_mm: number;
        y_mm: number;
        z_mm: number;
        w: number;
        h: number;
        yaw: number;
        pitch: number;
        valid: boolean;
        rxTime: number;
        constructor() {
            this.type = 0;
            this.ver = 0;
            this.seq = 0;
            this.flags = 0;
            this.count = 0;
            this.score = 0;
            this.x_mm = 0;
            this.y_mm = 0;
            this.z_mm = 0;
            this.w = 0;
            this.h = 0;
            this.yaw = 0;
            this.pitch = 0;
            this.valid = false;
            this.rxTime = 0;
        }
        copyInto(dst: CogniCapPacket): void {
            dst.type = this.type;
            dst.ver = this.ver;
            dst.seq = this.seq;
            dst.flags = this.flags;
            dst.count = this.count;
            dst.score = this.score;
            dst.x_mm = this.x_mm;
            dst.y_mm = this.y_mm;
            dst.z_mm = this.z_mm;
            dst.w = this.w;
            dst.h = this.h;
            dst.yaw = this.yaw;
            dst.pitch = this.pitch;
            dst.valid = this.valid;
            dst.rxTime = this.rxTime;
        }
    }

    class CogniCap {
        enabled: boolean;
        packet: CogniCapPacket;
        // Last packet per vision type — the cap round-robins enabled kinds,
        // so detected()/field getters must read per-type state or they'd
        // only answer while the most recent packet happens to be that kind.
        detPackets: CogniCapPacket[];
        serviceStatus: number[];

        constructor() {
            this.enabled = false;
            this.packet = new CogniCapPacket();
            this.detPackets = [];
            this.serviceStatus = [];
        }
        init() {
            // Open all 4 channels on the TCA9546A I2C mux
            robotPuPro.i2cWriteNumber(MUX_ADDR, 0x0F, NumberFormat.Int8LE, false);
            basic.pause(2000);
        }
        setService(type: number, on: boolean) {
            this.serviceStatus[type] = on ? SVC_ON : SVC_OFF;
            robotPuPro.i2cWriteBuffer(ESP32_ADDR, Buffer.fromArray([CMD_SERVICE_ENABLE, type, on ? 1 : 0]), false);
        }
        start() {
            this.enabled = true;
            let self = this;
            // Keep enabled services running (camera reboots clear them)
            control.inBackground(function () {
                while (self.enabled) {
                    for (let i = 0; i < KNOWN_SERVICES.length; i++) {
                        let svc = KNOWN_SERVICES[i];
                        if (self.serviceStatus[svc] == SVC_OFF) {
                            self.setService(svc, false);
                        } else {
                            self.setService(svc, true);
                        }
                        basic.pause(i == KNOWN_SERVICES.length - 1 ? 30000 : 500);
                    }
                }
            });
            // Poll I2C packets
            control.inBackground(function () {
                while (self.enabled) {
                    robotPuPro.watchdogHeartbeat(robotPuPro.WD_CH_CAP);
                    // read data from ESP32-S3
                    self.read();
                    // Sample microphone for attention sound spikes
                    if (input.soundLevel() > attSoundThreshold) {
                        attentionCount[ATT_SOUND] = (attentionCount[ATT_SOUND] || 0) + 1;
                    }
                    basic.pause(20);
                }
            });
            // decay all attention counters
            control.inBackground(function () {
                while (self.enabled) {
                    for (let i = 0; i < ATTENTION_TYPES.length; i++) {
                        let t = ATTENTION_TYPES[i];
                        attentionCount[t] = (attentionCount[t] || 0) * attDecay;
                    }
                    basic.pause(1000);
                }
            });
            // Dispatch queued events in a separate fiber: slow or blocking user
            // handlers (servo writes, animations) cannot stall the I2C poll.
            // Each event gets its own fiber so a handler that blocks forever
            // (e.g. waiting on a wedged voice queue) can never stall delivery
            // of later events — the dispatcher keeps running and only that
            // event's fiber is lost. busyHandlerFibers caps how many wedged
            // handler fibers can leak before new events start dropping.
            control.inBackground(function () {
                while (self.enabled) {
                    if (eventQueueType.length > 0) {
                        let t = eventQueueType.shift() || 0;
                        let tok = eventQueueToken.shift() || 0;
                        if (busyHandlerFibers >= HANDLER_FIBER_MAX) {
                            if (!warnedBusyHandlers) {
                                warnedBusyHandlers = true;
                                debugLog("cognicap: handlers wedged, dropping events");
                            }
                            continue;
                        }
                        busyHandlerFibers += 1;
                        control.inBackground(function () {
                            dispatch(t, tok);
                            busyHandlerFibers -= 1;
                        });
                    } else {
                        basic.pause(5);
                    }
                }
            });
            // Poll watchdog: reset when reads stop succeeding after they once
            // worked. If packets never arrived at all, warn over serial instead
            // of reboot-looping (the cap is probably just not attached).
            // Also reaps wedged handler fibers: if HANDLER_FIBER_MAX handler
            // fibers stay wedged for WEDGED_REBOOT_MS, a reset is the only way
            // to reclaim their stacks (CODAL cannot kill a parked fiber). A
            // full minute of maxed-out handlers is already a pathological
            // state, so rebooting is the safe recovery.
            let wedgedSince = 0;
            control.inBackground(function () {
                while (self.enabled) {
                    basic.pause(1000);
                    if (!self.enabled) break;
                    if (everOk && input.runningTime() - lastOkMs > WATCHDOG_STALL_MS) {
                        // Mark first: GPREGRET survives the reset so the next
                        // boot can show the reason on the LED matrix.
                        markRebootReason(1);
                        // Spawn the reset fiber before printing: debugLog is
                        // gated, but even a user-enabled writeLine can park on
                        // a full TX buffer — recovery must not die on a print.
                        control.inBackground(function () {
                            basic.pause(120);
                            control.reset();
                        });
                        debugLog("cognicap: i2c poll stalled, resetting");
                        basic.pause(100);
                        control.reset();
                    } else if (!everOk && input.runningTime() > 10000 && !warnedNoDevice) {
                        warnedNoDevice = true;
                        debugLog("cognicap: no i2c packets yet - is the cap connected?");
                    }
                    if (busyHandlerFibers >= HANDLER_FIBER_MAX) {
                        if (wedgedSince == 0) wedgedSince = input.runningTime();
                        if (input.runningTime() - wedgedSince > WEDGED_REBOOT_MS) {
                            markRebootReason(2);
                            control.inBackground(function () {
                                basic.pause(120);
                                control.reset();
                            });
                            debugLog("cognicap: handler fibers wedged too long, resetting");
                            basic.pause(100);
                            control.reset();
                        }
                    } else {
                        wedgedSince = 0;
                    }
                }
            });
        }
        stop() {
            this.enabled = false;
            robotPuPro.watchdogRelease(robotPuPro.WD_CH_CAP);
        }
        read() {
            let buf = robotPuPro.i2cReadBuffer(ESP32_ADDR, SIZE, false);
            if (buf.length != SIZE) {
                failCount += 1;
                if (failCount == 50) {
                    debugLog("cognicap: i2c poll failing");
                }
                return;
            }
            // The cap pushes one packet per request into its TX FIFO; if a
            // transfer is ever cut short (e.g. a reset mid-read) the leftover
            // bytes stay queued and every later read lands inside a packet.
            // buf[1] always holds the protocol version, so a wrong value
            // means the stream drifted — drain the stale head with one
            // oversized read to realign.
            let off = 0;
            if (buf[1] != PROTO_VER) {
                // Type byte must precede the version; 0x2F leaves headroom for
                // vision types added after 0x24 so resync can't deadlock later.
                for (let i = 1; i < SIZE; i++) {
                    if (buf[i] == PROTO_VER && buf[i - 1] <= 0x2F) { off = i - 1; break; }
                }
                if (off <= 0) {
                    failCount += 1;
                    return;
                }
                // off = stale bytes still queued; reading SIZE+off drains the
                // tail plus exactly one whole packet that starts at wide[off].
                let wide = robotPuPro.i2cReadBuffer(ESP32_ADDR, SIZE + off, false);
                if (wide.length != SIZE + off || wide[off + 1] != PROTO_VER) {
                    failCount += 1;
                    return;   // don't parse a half-drained or wrongly aligned buf
                }
                debugLog("cognicap: i2c resync off=" + off);
                buf = wide;
            }
            failCount = 0;
            lastOkMs = input.runningTime();
            everOk = true;
            this.parse(buf, off);
            let p = this.packet;
            if (p.seq != attLastPacketSeq[p.type]) {
                attLastPacketSeq[p.type] = p.seq;
                // A new seq = a fresh detection sample. The cap re-serves the
                // last packet with the same seq when nothing changed, so this
                // timestamp is the only way to tell "object gone" apart from
                // "same packet replayed".
                freshRxMs[p.type] = p.rxTime;
                if (ATTENTION_TYPES.indexOf(p.type) >= 0) {
                    let add = p.type == EVT_VOICE ? 1 : p.count;
                    attentionCount[p.type] = (attentionCount[p.type] || 0) + add;
                }
            }
            // Idle packets are just "nothing pending" keep-alives — never
            // surface them as events.
            if (p.type == EVT_IDLE) return;
            // Voice tokens stream continuously while a command is active.
            // Dispatch on a token change; the same token can re-fire after a
            // gap so a repeated command is still one event per utterance.
            if (p.type == EVT_VOICE) {
                let nowMs = input.runningTime();
                if (p.count == voiceLastToken && nowMs - voiceLastMs < VOICE_REFIRE_MS) return;
                voiceLastToken = p.count;
                voiceLastMs = nowMs;
            }
            // Deduplicate wake/service/status packets, but deliver every EVT_VOICE packet
            // so the user's handler can refresh continuous actions (e.g. keep walking).
            if (p.type < 0x20 && p.type != EVT_VOICE) {
                if (lastEventSeq[p.type] === p.seq) return;
                lastEventSeq[p.type] = p.seq;
            }
            // QR text chunks are consumed here, not dispatched per-chunk —
            // an event fires only once a full payload is reassembled.
            if (p.type == EVT_QR_TEXT) {
                qrTextChunk(buf, p, off);
                return;
            }
            // Vision events are edge-triggered: the cap streams packets every
            // poll (including empty ones after the object is lost), so only
            // fire on the not-detected -> detected transition.
            if (p.type >= 0x20) {
                let det = p.valid && p.count > 0;
                let was = evtDetected[p.type] || false;
                evtDetected[p.type] = det;
                if (!det || was) return;
            }
            // Queue the event instead of dispatching inline: user handlers must
            // never block the I2C poll fiber.
            enqueueEvent(p.type, p.count);
        }
        parse(buf: Buffer, off: number) {
            let p = this.packet;
            p.type = buf[off];
            p.ver = buf[off + 1];
            p.seq = buf[off + 2];
            p.flags = buf[off + 3];
            p.count = buf[off + 4];
            p.score = buf[off + 5];
            p.x_mm = p.y_mm = p.z_mm = p.w = p.h = p.yaw = p.pitch = 0;
            if (p.type >= 0x20 && off + 18 <= buf.length) {
                p.x_mm = i16(buf, off + 6);
                p.y_mm = i16(buf, off + 8);
                p.z_mm = i16(buf, off + 10);
                p.w = u16(buf, off + 12);
                p.h = u16(buf, off + 14);
                p.yaw = i8(buf[off + 16]);
                p.pitch = i8(buf[off + 17]);
            }
            // set fresh if the sequence number is different
            p.valid = (p.flags & VALID) != 0;
            p.rxTime = input.runningTime();
            if (p.type >= 0x20) {
                if (!this.detPackets[p.type]) this.detPackets[p.type] = new CogniCapPacket();
                p.copyInto(this.detPackets[p.type]);
            }
        }
        detected(kind: number): boolean {
            let p = this.detPackets[kind];
            return this.enabled && p != null && p.count > 0 && p.valid &&
                input.runningTime() - (freshRxMs[kind] || -100000) < DETECT_FRESH_MS;
        }
    }

    let cap: CogniCap;
    let running = false;
    function ensureCap(): CogniCap {
        if (!cap) {
            cap = new CogniCap();
            cap.init();
        }
        return cap;
    }

    // I2C callback registry
    let handlers: (() => void)[] = [];
    let actionHandlers: (() => void)[] = [];
    let voiceCommandHandler: (() => void) | undefined = undefined;
    let lastVoiceCommandToken: number = -1;
    let lastEventSeq: number[] = [];
    // rxTime of the last packet whose seq changed, per type — detection
    // freshness signal for detected().
    let freshRxMs: number[] = [];
    const DETECT_FRESH_MS = 500;
    // Edge-trigger state for vision detection events (keyed by packet type).
    let evtDetected: boolean[] = [];
    // Voice token dedup: same token re-streamed within VOICE_REFIRE_MS is one
    // utterance; a different token always fires immediately.
    const VOICE_REFIRE_MS = 1000;
    let voiceLastToken = -1;
    let voiceLastMs = -VOICE_REFIRE_MS;

    // Poll liveness watchdog: if reads stop succeeding after having worked,
    // the bus or this program is wedged — reset to recover instead of staying
    // dead until a manual power cycle.
    const WATCHDOG_STALL_MS = 5000;
    const EVENT_QUEUE_MAX = 16;
    // Per-event handler fibers: a user handler that blocks forever leaks one
    // fiber but can never stall the dispatcher — once HANDLER_FIBER_MAX are
    // wedged, further events drop with a serial warning instead of freezing.
    const HANDLER_FIBER_MAX = 4;
    // Grace period before the watchdog reclaims wedged handler fibers via a
    // reset — long enough that legitimately slow handlers are not disturbed.
    const WEDGED_REBOOT_MS = 60000;
    let busyHandlerFibers = 0;
    let warnedBusyHandlers = false;
    let lastOkMs = 0;
    let everOk = false;
    let failCount = 0;
    let warnedNoDevice = false;
    let eventQueueType: number[] = [];
    let eventQueueToken: number[] = [];

    function enqueueEvent(type: number, token: number): void {
        if (eventQueueType.length >= EVENT_QUEUE_MAX) {
            eventQueueType.shift();
            eventQueueToken.shift();
        }
        eventQueueType.push(type);
        eventQueueToken.push(token);
    }
    function isActionToken(type: number): boolean {
        return type == EVT_ACTION || type == EVT_VOICE;
    }

    function dispatch(type: number, token: number = 0): void {
        if (type == EVT_VOICE) {
            lastVoiceCommandToken = token;
        }
        let handler = handlers[type];
        if (handler) handler();
        if (type == EVT_SENTIMENT) {
            applySentiment(token);
        } else if (isActionToken(type)) {
            let ah = actionHandlers[token];
            if (ah) {
                ah();
            } else if (type == EVT_VOICE && voiceCommandHandler) {
                voiceCommandHandler();
            }
        }
    }

    // Voice command action engine: map I2C VoiceAction tokens to robotPuPro.start.
    // Off by default so users are not surprised by automatic robot motion or sounds.
    // All voice actions must come from user code. There is no default engine.

    /**
     * Sentiment / feedback token values.
     * Positive tokens reward the last personality action; negative tokens punish it.
     */
    function sentimentReward(token: number): number {
        switch (token) {
            case Sentiment.No: return -20;
            case Sentiment.Bad: return -10;
            case Sentiment.Okay: return -1;
            case Sentiment.Good: return 5;
            case Sentiment.Great: return 8;
            case Sentiment.Excellent: return 10;
            default: return 0;
        }
    }

    /**
     * Use a sentiment token to update the Q-table entry for the last state-action pair.
     * Positive sentiment brightens the eyes; negative sentiment dims them.
     */
    function applySentiment(token: number): void {
        const reward = sentimentReward(token);
        if (attLastState >= 0 && attLastAction >= 0) {
            const old = getQValue(attLastState, attLastAction);
            // bounded update: Q slides toward recent reward, so one loud
            // opinion can't lock a behavior in forever
            setQValue(attLastState, attLastAction, old + qAlpha * (reward - old));
        }
        if (reward > 0) {
            robotPuPro.leftEyeBright(0.01 * reward);
            robotPuPro.rightEyeBright(0.01 * reward);
        } else if (reward < 0) {
            robotPuPro.leftEyeBright(0);
            robotPuPro.rightEyeBright(0);
        }
    }

    /**
     * Run code when a selected object is detected.
     * @param object the object to watch for
     * @param handler the code to run
     */
    //% block="on %object detected"
    //% group="Events"
    //% weight=100 blockGap=8
    export function onObjectDetected(object: CapObject, handler: () => void): void {
        handlers[object] = handler;
    }

    /**
     * Run code when an I2C message of the given type arrives.
     * @param type the message type byte (0-255)
     * @param handler the code to run
     */
    //% block="on I2C message type %type"
    //% type.min=0 type.max=255
    //% group="Events"
    //% weight=96 blockGap=8
    export function onI2CMessage(type: number, handler: () => void): void {
        if (type < 0 || type > 255) return;
        handlers[type] = handler;
    }

    /**
     * X position from the latest I2C packet (mm).
     */
    //% block="last object x (mm)"
    //% group="I2C Callbacks"
    export function lastObjectX(): number { return cap ? cap.packet.x_mm : 0; }

    /**
     * Y position from the latest I2C packet (mm).
     */
    //% block="last object y (mm)"
    //% group="I2C Callbacks"
    export function lastObjectY(): number { return cap ? cap.packet.y_mm : 0; }

    /**
     * Z position from the latest I2C packet (mm).
     */
    //% block="last object z (mm)"
    //% group="I2C Callbacks"
    export function lastObjectZ(): number { return cap ? cap.packet.z_mm : 0; }

    /**
     * Width from the latest I2C packet (pixels).
     */
    //% block="last object width"
    //% group="I2C Callbacks"
    export function lastObjectWidth(): number { return cap ? cap.packet.w : 0; }

    /**
     * Height from the latest I2C packet (pixels).
     */
    //% block="last object height"
    //% group="I2C Callbacks"
    export function lastObjectHeight(): number { return cap ? cap.packet.h : 0; }

    /**
     * Yaw angle from the latest I2C packet (degrees).
     */
    //% block="last object yaw"
    //% group="I2C Callbacks"
    export function lastObjectYaw(): number { return cap ? cap.packet.yaw : 0; }

    /**
     * Pitch angle from the latest I2C packet (degrees).
     */
    //% block="last object pitch"
    //% group="I2C Callbacks"
    export function lastObjectPitch(): number { return cap ? cap.packet.pitch : 0; }

    /**
     * Message type from the latest I2C packet.
     */
    //% block="last message type"
    //% group="I2C Callbacks"
    export function lastMessageType(): number { return cap ? cap.packet.type : 0; }

    /**
     * Object count from the latest I2C packet.
     */
    //% block="last object count"
    //% group="I2C Callbacks"
    export function lastObjectCount(): number { return cap ? cap.packet.count : 0; }

    /**
     * Confidence from the latest I2C packet (0-255).
     */
    //% block="last object confidence"
    //% group="I2C Callbacks"
    export function lastObjectConfidence(): number { return cap ? cap.packet.score : 0; }

    /**
     * True if the latest I2C packet is fresh and valid.
     */
    //% block="last object valid"
    //% group="I2C Callbacks"
    export function lastObjectValid(): boolean { return cap ? cap.packet.valid : false; }

    /**
     * The decoded text of the primary QR code.
     * Empty until the full payload has been received.
     */
    //% block="QR text"
    //% group="Vision"
    export function qrText(): string {
        return qrDecodedText;
    }

    /**
     * Run code when a QR code's full text has been received.
     * @param handler the code to run
     */
    //% block="on QR code text"
    //% group="Events"
    //% weight=95 blockGap=8
    export function onQrText(handler: () => void): void {
        handlers[EVT_QR_TEXT] = handler;
    }

    /**
     * Rewind the QR text stream to a byte offset (0 re-streams from the start).
     * Use after a missed chunk instead of waiting for the wrap-around.
     * @param offset byte offset to seek to
     */
    //% block="QR text seek %offset"
    //% group="Vision"
    //% advanced=true
    export function qrTextSeek(offset: number): void {
        robotPuPro.i2cWriteBuffer(ESP32_ADDR, Buffer.fromArray([0x0B, offset & 0xFF]), false);
    }

    /**
     * Print the latest I2C packet to serial.
     */
    //% block="print I2C packet"
    //% group="I2C Callbacks"
    export function printI2CPacket(): void {
        if (!cap || !serialDebugEnabled) return;
        let p = cap.packet;
        if (p.type >= 0x20) {
            debugLog(
                "obj type=" + p.type + " ver=" + p.ver + " seq=" + p.seq +
                " flags=" + p.flags + " count=" + p.count + " score=" + p.score +
                " x_mm=" + p.x_mm + " y_mm=" + p.y_mm + " z_mm=" + p.z_mm +
                " w=" + p.w + " h=" + p.h +
                " yaw=" + p.yaw + " pitch=" + p.pitch
            );
        } else {
            debugLog(
                "tok type=" + p.type + " ver=" + p.ver + " seq=" + p.seq +
                " flags=" + p.flags + " token=" + p.count + " score=" + p.score
            );
        }
    }

    // Head tracking state
    let currentYaw = 0;
    let currentPitch = 0;
    function cacheHead() {
        let targets = robotPuPro.servoTargets();
        currentYaw = targets[4];
        currentPitch = targets[5];
    }

    // Q-table state
    let maxStates = 64;
    let maxActions = 8;
    let qAlpha = 0.4;      // learning rate — how fast new evidence moves Q
    let qGamma = 0.5;      // discount — values the next state half as much
    let qTable: number[][] = [];

    // Attention-attractor state
    let attSoundThreshold = 120;
    let attWFace = 1;        // attention reward weight: face seen
    let attWVoice = 2;       // attention reward weight: voice/wake events
    let attWSound = 1;       // attention reward weight: loud sound spikes
    let attDecay = 0.68;     // per-second decay applied to attention counters
    let attExplorePercent = 25;
    // Attention counters keyed by event type (EVT_VOICE, EVT_WAKE, EVT_FACE, EVT_SOCCER_BALL, EVT_SOCCER_GOAL) plus sound
    const ATT_SOUND = 0x30;
    const ATTENTION_TYPES = [EVT_VOICE, EVT_WAKE, EVT_FACE, EVT_SOCCER_BALL, EVT_SOCCER_GOAL, ATT_SOUND];
    let attentionCount: number[] = [];
    let attLastState = -1;
    let attLastAction = -1;

    // QR text stream (EVT_QR_TEXT): reassembles the primary code's payload
    // from 11-byte chunks keyed by (text_id, total_len). See I2C_PROTOCOL §3.4.
    let qrTextId = -1;
    let qrTextTotal = 0;
    let qrTextBuf: Buffer = pins.createBuffer(0);
    let qrChunksSeen: boolean[] = [];
    let qrFilled = 0;
    let qrComplete = false;
    let qrDecodedText = "";

    function qrTextChunk(buf: Buffer, p: CogniCapPacket, off: number): void {
        if (p.count != qrTextId || p.score != qrTextTotal) {
            // New text version: start a fresh reassembly buffer.
            qrTextId = p.count;
            qrTextTotal = p.score;
            qrTextBuf = pins.createBuffer(p.score);
            qrChunksSeen = [];
            qrFilled = 0;
            qrComplete = false;
        }
        if (qrTextTotal <= 0) return;
        let offset = buf[off + 6];
        if (offset >= qrTextTotal) return;
        let n = Math.min(11, qrTextTotal - offset);
        let ci = Math.floor(offset / 11);
        if (!qrChunksSeen[ci]) {
            qrChunksSeen[ci] = true;
            qrFilled += n;
        }
        for (let i = 0; i < n; i++) {
            qrTextBuf.setNumber(NumberFormat.UInt8LE, offset + i, buf[off + 7 + i]);
        }
        if (qrFilled >= qrTextTotal && !qrComplete) {
            // Fire once per (text_id, total_len); the cap re-streams chunks
            // cyclically so duplicates would re-trigger the event otherwise.
            qrComplete = true;
            qrDecodedText = qrTextBuf.toString();
            enqueueEvent(EVT_QR_TEXT, qrTextId);
        }
    }
    let attLastPacketSeq: number[] = [];

    /**
     * Reset the Q-table to all zeros.
     */
    //% block="reset Q-table"
    //% group="AI"
    export function resetQTable(): void {
        qTable = [];
        for (let s = 0; s < maxStates; s++) {
            let row: number[] = [];
            for (let a = 0; a < maxActions; a++) {
                row.push(0);
            }
            qTable.push(row);
        }
    }

    function ensureQTable(): void {
        if (!qTable || qTable.length != maxStates) {
            resetQTable();
        }
    }

    /**
     * Start the CogniCap co-processor and begin polling I2C packets.
     */
    //% block="start CogniCap"
    //% group="Setup"
    export function startCogniCap(): void {
        if (running) return;
        running = true;
        ensureCap().start();
    }

    /**
     * Stop CogniCap background loops.
     */
    //% block="stop CogniCap"
    //% group="Setup"
    export function stopCogniCap(): void {
        if (cap) cap.stop();
        running = false;
    }

    /**
     * Enable or disable a detection service on the ESP32-S3.
     * @param object the object service to toggle
     * @param enabled true to enable, false to disable
     */
    //% block="enable %object detection %enabled"
    //% group="Setup"
    export function enableDetection(object: CapObject, enabled: boolean): void {
        ensureCap().setService(object, enabled);
    }

    /**
     * Enable only the selected detection services and turn off all other object detections
     * to save ESP32-S3 processing power.
     * @param objects the CapObject detections to keep enabled
     */
    //% block="enable detections %objects"
    //% objects.shadow="lists_create_with"
    //% group="Setup"
    export function enableDetections(objects: CapObject[]): void {
        let all = [CapObject.Face, CapObject.Ball, CapObject.Goal, CapObject.Qr];
        let c = ensureCap();
        for (let i = 0; i < all.length; i++) {
            let o = all[i];
            c.setService(o, objects.indexOf(o) >= 0);
        }
    }

    /**
     * Return true when the selected object is currently detected and fresh.
     * @param object the object to check
     */
    //% block="%object detected"
    //% group="Vision"
    export function objectDetected(object: CapObject): boolean {
        return ensureCap().detected(object);
    }

    function objectField(object: CapObject, getter: (p: CogniCapPacket) => number): number {
        ensureCap();
        return cap.detected(object) ? getter(cap.detPackets[object]) : 0;
    }

    /**
     * X position of the detected object in millimetres (camera frame).
     * @param object the object to read
     */
    //% block="%object x (mm)"
    //% group="Vision"
    export function objectX(object: CapObject): number {
        return objectField(object, p => p.x_mm);
    }

    /**
     * Y position of the detected object in millimetres (camera frame).
     * @param object the object to read
     */
    //% block="%object y (mm)"
    //% group="Vision"
    export function objectY(object: CapObject): number {
        return objectField(object, p => p.y_mm);
    }

    /**
     * Width of the detected object box in pixels.
     * @param object the object to read
     */
    //% block="%object width"
    //% group="Vision"
    export function objectWidth(object: CapObject): number {
        return objectField(object, p => p.w);
    }

    /**
     * Height of the detected object box in pixels.
     * @param object the object to read
     */
    //% block="%object height"
    //% group="Vision"
    export function objectHeight(object: CapObject): number {
        return objectField(object, p => p.h);
    }

    /**
     * Yaw angle to the detected object in degrees.
     * @param object the object to read
     */
    //% block="%object yaw"
    //% group="Vision"
    export function objectYaw(object: CapObject): number {
        return objectField(object, p => p.yaw);
    }

    /**
     * Pitch angle to the detected object in degrees.
     * @param object the object to read
     */
    //% block="%object pitch"
    //% group="Vision"
    export function objectPitch(object: CapObject): number {
        return objectField(object, p => p.pitch);
    }

    // Voice / action token name table
    const VOICE_NAMES = [
        "", "rest", "go", "back", "stop", "jump", "kick", "sing", "talk", "dance",
        "left", "right", "straight", "wakeup", "walk", "walk backward", "turn left",
        "turn right", "explore", "sit", "stand", "laugh", "cry", "scream", "funny",
        "blink", "greet", "drive", "calibrate", "duck", "attention", "",
        "record", "video", "photo"
    ];

    // Sentiment / feedback token name table
    const SENTIMENT_NAMES = [
        "", "bad", "okay", "good", "great", "excellent"
    ];

    /**
     * Get the latest action-token name as a string (e.g. "go", "straight").
     */
    //% block="latest voice command"
    //% group="Voice"
    export function getVoiceCommand(): string {
        let t = lastActionToken();
        return t >= 0 && t < VOICE_NAMES.length ? VOICE_NAMES[t] : "";
    }

    /**
     * Latest action token value from the last I2C action message (0-255).
     */
    //% block="last action token"
    //% group="Voice"
    export function lastActionToken(): number {
        return cap && isActionToken(cap.packet.type) && cap.packet.valid ? cap.packet.count : 0;
    }

    /**
     * Run code when a wake word is detected.
     * @param handler the code to run
     */
    //% block="on wake word"
    //% group="Events"
    //% weight=98 blockGap=8
    export function onWakeWord(handler: () => void): void {
        handlers[EVT_WAKE] = handler;
    }

    /**
     * Run code when a voice action token is received.
     * @param action the action token to watch for
     * @param handler the code to run
     */
    //% block="on voice command %action"
    //% group="Events"
    //% weight=99 blockGap=8
    export function onVoiceAction(action: VoiceAction, handler: () => void): void {
        actionHandlers[action] = handler;
    }

    /**
     * Run code when any voice command is received.
     * Use `last voice command` inside the handler to decide which action to run.
     */
    //% block="on any voice command"
    //% group="Events"
    //% weight=97 blockGap=8
    export function onVoiceCommand(handler: () => void): void {
        voiceCommandHandler = handler;
    }

    /**
     * Get the most recent voice command token received from CogniCap.
     */
    //% block="last voice command"
    //% group="Voice"
    export function lastVoiceCommand(): number {
        return lastVoiceCommandToken;
    }

    /**
     * Enable or disable the MultiNet/mock voice command service on the ESP32-S3.
     * @param enabled true to enable, false to disable
     */
    //% block="enable voice commands %enabled"
    //% group="Setup"
    export function enableVoiceCommands(enabled: boolean): void {
        ensureCap().setService(EVT_VOICE, enabled);
    }

    /**
     * Enable or disable the sentiment feedback service on the ESP32-S3.
     * @param enabled true to enable, false to disable
     */
    //% block="enable sentiment feedback %enabled"
    //% group="Setup"
    export function enableSentimentCommands(enabled: boolean): void {
        ensureCap().setService(EVT_SENTIMENT, enabled);
    }

    /**
     * Store a reward for a state-action pair.
    /**
     * Store a reward for a state-action pair.
     * @param state the state index
     * @param action the action index
     * @param reward the reward value
     */
    //% block="set Q reward for state %state action %action to %reward"
    //% group="AI"
    export function setQValue(state: number, action: number, reward: number): void {
        if (state != Math.floor(state) || state < 0 || state >= maxStates ||
            action != Math.floor(action) || action < 0 || action >= maxActions) return;
        ensureQTable();
        qTable[state][action] = reward;
    }

    /**
     * Read the current Q value for a state-action pair.
     * @param state the state index
     * @param action the action index
     */
    //% block="Q value for state %state action %action"
    //% group="AI"
    export function getQValue(state: number, action: number): number {
        if (state != Math.floor(state) || state < 0 || state >= maxStates ||
            action != Math.floor(action) || action < 0 || action >= maxActions) return 0;
        ensureQTable();
        return qTable[state][action];
    }

    /**
     * Return the action with the highest Q value for a state.
     * @param state the state index
     */
    //% block="best Q action for state %state"
    //% group="AI"
    export function getBestAction(state: number): number {
        if (state != Math.floor(state) || state < 0 || state >= maxStates) return 0;
        ensureQTable();
        let best = 0;
        for (let a = 1; a < maxActions; a++) {
            if (qTable[state][a] > qTable[state][best]) {
                best = a;
            }
        }
        return best;
    }

    /**
     * Tune Q-learning temperament: learning rate (0..1, higher = adapts
     * faster, forgets faster) and discount (0..1, higher = cares more
     * about what an action leads to next). Defaults 0.4 / 0.5.
     * @param alpha learning rate 0..1
     * @param gamma discount factor 0..1
     */
    //% block="set Q learning rate %alpha discount %gamma"
    //% alpha.min=0 alpha.max=1 alpha.defl=0.4
    //% gamma.min=0 gamma.max=1 gamma.defl=0.5
    //% group="AI"
    export function setQLearning(alpha: number, gamma: number): void {
        qAlpha = Math.max(0, Math.min(1, alpha));
        qGamma = Math.max(0, Math.min(1, gamma));
    }

    /**
     * Set what counts as attention for the reward signal: face detections,
     * voice/wake events, and loud-sound spikes each contribute their weight
     * per observation. Defaults 1 / 2 / 1 (voice counts double — talking
     * to the robot is stronger attention than a glance).
     * @param face weight per face observation
     * @param voice weight per voice/wake event
     * @param sound weight per loud-sound spike
     */
    //% block="set attention rewards face %face voice %voice sound %sound"
    //% face.defl=1 voice.defl=2 sound.defl=1
    //% group="AI"
    export function setAttentionRewardWeights(face: number, voice: number, sound: number): void {
        attWFace = face;
        attWVoice = voice;
        attWSound = sound;
    }

    /**
     * Set how fast attention counters decay per second (0..1). Higher =
     * longer memory of recent attention; lower = the robot reacts only to
     * very recent engagement. Default 0.68.
     * @param decay retention per second 0..1
     */
    //% block="set attention decay %decay"
    //% decay.min=0 decay.max=1 decay.defl=0.68
    //% group="AI"
    export function setAttentionDecay(decay: number): void {
        attDecay = Math.max(0, Math.min(1, decay));
    }

    /**
     * Set the sound-level threshold for counting attention spikes.
     * @param threshold sound level 0..255
     */
    //% block="set attention sound threshold %threshold"
    //% threshold.min=0 threshold.max=255
    //% group="AI"
    export function setAttentionSoundThreshold(threshold: number): void {
        attSoundThreshold = threshold;
    }

    /**
     * Set the chance (0..100) of picking a random action instead of the best one.
     * @param percent exploration percentage
     */
    //% block="set attention explore chance to %percent"
    //% percent.min=0 percent.max=100
    //% group="AI"
    export function setAttentionExplore(percent: number): void {
        attExplorePercent = clamp(percent, 0, 100);
    }

    /**
     * Reset attention counters.
     */
    //% block="reset attention counters"
    //% group="AI"
    export function resetAttentionCounters(): void {
        for (let i = 0; i < ATTENTION_TYPES.length; i++) {
            attentionCount[ATTENTION_TYPES[i]] = 0;
        }
    }

    /**
     * Return the current attention state (0..7) from face, voice and sound activity.
     */
    //% block="attention state"
    //% group="AI"
    export function attentionState(): number {
        let s = 0;
        if ((attentionCount[EVT_FACE] || 0) > 0) s |= 1;
        if ((attentionCount[EVT_VOICE] || 0) + (attentionCount[EVT_WAKE] || 0) > 0) s |= 2;
        if ((attentionCount[ATT_SOUND] || 0) > 0) s |= 4;
        return s;
    }

    /**
     * Return a reward score based on the current attention counters.
     */
    //% block="attention reward"
    //% group="AI"
    export function attentionReward(): number {
        return (attentionCount[EVT_FACE] || 0) * attWFace
             + ((attentionCount[EVT_VOICE] || 0) + (attentionCount[EVT_WAKE] || 0)) * attWVoice
             + (attentionCount[ATT_SOUND] || 0) * attWSound;
    }

    /**
     * Update the Q-table with the reward for the last action, then pick the best
     * attention action for the current state and return it.
     */
    //% block="attention action"
    //% group="AI"
    export function attentionAction(): number {
        ensureQTable();
        let s = attentionState();
        let reward = attentionReward();
        if (attLastState >= 0 && attLastAction >= 0) {
            // TD update: Q(s,a) += α·(r + γ·max_a'Q(s',a') − Q(s,a)) —
            // bounded, forgets gradually, no runaway accumulation
            const old = getQValue(attLastState, attLastAction);
            const future = getQValue(s, getBestAction(s));
            setQValue(attLastState, attLastAction,
                      old + qAlpha * (reward + qGamma * future - old));
        }
        resetAttentionCounters();
        let a = getBestAction(s);
        if (Math.randomRange(0, 99) < attExplorePercent) {
            a = Math.randomRange(0, maxActions - 1);
        }
        attLastState = s;
        attLastAction = a;
        return a;
    }

    // Generic object tracking state (indexed by CapObject enum value)
    let trackYawLocks: number[] = [];
    let trackPitchLocks: number[] = [];
    let trackLastSeen: number[] = [];
    let trackInterval: number[] = [];

    function moveHead(yawDelta: number, pitchDelta: number, brightEyes: boolean) {
        let nextYaw = clamp(currentYaw + yawDelta, -45, 45);
        let nextPitch = clamp(currentPitch + pitchDelta, -45, 45);
        robotPuPro.servoStep(robotPuPro.ServoJoint.HeadYaw, nextYaw, 8);
        robotPuPro.servoStep(robotPuPro.ServoJoint.HeadPitch, nextPitch, 8);
        currentYaw = nextYaw;
        currentPitch = nextPitch;
        if (brightEyes) {
            robotPuPro.leftEyeBright(0.01);
            robotPuPro.rightEyeBright(0.01);
        }
    }

    /**
     * Move the head so the selected object stays centred. Coasts briefly
     * through dropouts and blinks the eyes brighter the longer it is lost.
     * Call repeatedly, e.g. in a forever loop or while a flag is set.
     * Switches the robot to API action mode (gait stops in its last pose)
     * so no running action fights the head servos.
     * @param object the object to track
     * @param trackGain position offset gain (higher = snappier, may oscillate), if < 0, it will untrack object.
     * @param trackSpeed servo step speed (higher = faster, may oscillate)
     */
    //% block="head track %object with gain %trackGain and speed %trackSpeed"
    //% trackGain.defl=0.05 trackSpeed.defl=0.3
    //% group="Action"
    export function headTrackObject(object: CapObject,
                                    trackGain: number = 0.05, trackSpeed: number = 0.3): void {
        // API mode does nothing in the gait loop, so tracking owns the head
        // instead of fighting the running action for servos 4 and 5.
        robotPuPro.start(robotPuPro.Action.API, 0)
        const LOST_TIMEOUT_MS = 1000;
        const DECAY = 0.7;
        let c = ensureCap();
        let now = input.runningTime();
        let smoothYaw = trackYawLocks[object] || 0;
        let smoothPitch = trackPitchLocks[object] || 0;
        let lastSeen = trackLastSeen[object] || 0;
        if (c.detected(object)) {
            trackInterval[object] = now - lastSeen;
            trackLastSeen[object] = now;
            smoothYaw = 0.5 * smoothYaw + 0.5 * c.detPackets[object].yaw;
            smoothPitch = 0.5 * smoothPitch + 0.5 * c.detPackets[object].pitch;
            robotPuPro.leftEyeBright(0.05);
            robotPuPro.rightEyeBright(0.05);
        } else if (now - lastSeen < Math.min(trackInterval[object] || LOST_TIMEOUT_MS, LOST_TIMEOUT_MS)) {
            // Coast through a brief dropout.
            smoothYaw = smoothYaw * DECAY;
            smoothPitch = smoothPitch * DECAY;
            robotPuPro.blink(1);
        } else if (now - lastSeen < 2 * LOST_TIMEOUT_MS) {
            smoothYaw = 0;
            smoothPitch = 0;
            robotPuPro.blink(2);
        } else {
            // Still lost: bright eyes signal searching.
            robotPuPro.blink(3);
        }
        trackYawLocks[object] = smoothYaw;
        trackPitchLocks[object] = smoothPitch;
        let targets = robotPuPro.servoTargets();
        // yaw >0 = object on the right; HeadYaw servo +deg = look left,
        // so the target subtracts the yaw error to face the object.
        robotPuPro.servoStep(robotPuPro.ServoJoint.HeadYaw, targets[4] - smoothYaw * trackGain, Math.max(2, Math.abs(smoothYaw * trackSpeed)));
        robotPuPro.servoStep(robotPuPro.ServoJoint.HeadPitch, targets[5] + smoothPitch * trackGain, Math.max(2, Math.abs(smoothPitch * trackSpeed)));
    }

    // Generic object follow state. yaw/pitch smoothing is local to follow —
    // sharing trackYawLocks/trackPitchLocks with headTrackObject made the head
    // and the body chase each other (over-compensation, lost track).
    let followDistance = 0;
    let followLastTime = 0;
    let followSpeed = 0;
    let followTurn = 0;
    let followYaw = 0;
    let followPitch = 0;
    let LOST_TIMEOUT_MS = 5000;

    /**
     * Track an object with the head and compute walk speed/turn for the target distance.
     * @param object the object to follow
     * @param distance target distance to the object in millimetres
     * @param speedGain multiplier for forward speed based on distance error. If < 0, it will avoid objects
     * @param turnGain multiplier for turning based on yaw error. If < 0, it will avoid objects
     * @param decay follow-through decay multiplier while the object is temporarily out of view
     * @return slant distance to the object in millimetres (0 if never detected)
     */
    //% block="follow %object at %distance mm with speed gain %speedGain, turn gain %turnGain and decay %decay and get distance"
    //% group="Action"
    //% distance.defl=150
    //% speedGain.min=0.001 speedGain.max=2 speedGain.defl=0.6
    //% turnGain.min=-1 turnGain.max=1 turnGain.defl=0.15
    //% decay.min=0.001 decay.max=1 decay.defl=0.99
    export function followObject(object: CapObject, distance: number, speedGain: number = 0.6, turnGain: number = 0.15, decay: number = 0.99): number {
        let c = ensureCap();
        let now = input.runningTime();
        let y = followYaw;
        let p = followPitch;
        let lostT = now - followLastTime;
        if (c.detected(object)) {
            followLastTime = now;
            y = 0.9 * y + 0.1 * c.detPackets[object].yaw;
            p = 0.9 * p + 0.1 * c.detPackets[object].pitch;
            followYaw = y;
            followPitch = p;
            robotPuPro.leftEyeBright(0.01);
            robotPuPro.rightEyeBright(0.01);
            // True slant distance — y_mm alone under-reads off-axis objects.
            let pk = c.detPackets[object];
            followDistance = Math.round(Math.sqrt(pk.x_mm * pk.x_mm + pk.y_mm * pk.y_mm));
            followSpeed = Math.max(-6, Math.min(6, (followDistance - distance) * speedGain));
            // yaw >0 = object right, walk(+turn) = turn right, so
            // turnGain >0 steers toward the object and <0 steers away.
            followTurn = 0.8 * followTurn + 0.2 * Math.max(-1, Math.min(1, y * turnGain));
        } else if (lostT < LOST_TIMEOUT_MS *0.5) {
            // using previous values
            robotPuPro.sonarScan();
            robotPuPro.setExploreParam(false);
        } else if (lostT < LOST_TIMEOUT_MS) {
            // Follow through briefly when the object is temporarily out of view.
            y = y * decay;
            p = p * decay;
            followYaw = y;
            followPitch = p;
            followSpeed = followSpeed * decay;
            followTurn = followTurn * decay;
            robotPuPro.sonarScan();
            robotPuPro.setExploreParam(false);
        } else if (lostT < 2.0 * LOST_TIMEOUT_MS) {
            // Back up briefly to avoid overshooting — may reacquire the object.
            followSpeed = -4;
            robotPuPro.sonarScan();
            robotPuPro.setExploreParam(false);
        } else {
            // Object is long gone: actively search instead of backing up
            // forever. Push mode (steer into obstacles = shove the ball) for
            // the first stretch, then normal obstacle-avoiding wander.
            // Clear motion state so a stale speed/turn doesn't carry into
            // the next detection. Report a far distance rather than 0 —
            // 0 reads as "overshot" and would drive callers backward.
            followSpeed = 0;
            followTurn = 0;
            followDistance = 10000;
            robotPuPro.explore(lostT >= 3.0 * LOST_TIMEOUT_MS);
            return followDistance;
        }
        // Division of labor for keeping the object in view (proven in
        // tutorials/object-following.md):
        //   yaw   — the body turns (followTurn above) to center the object.
        //           Head yaw is left to the gait; no assist.
        //   pitch — head pitch via servo trim so the offset is baked into
        //           every gait frame (servoStep fights the pose machine).
        //           +10 baseline = look slightly down; p grows as the object
        //           gets close, so the head dips automatically.
        robotPuPro.setServoTrim(robotPuPro.ServoJoint.HeadPitch, p + 10);
        robotPuPro.walk(followSpeed, followTurn);
        return followDistance;
    }

    /**
     * Same as followObject but used as a statement — keeps the classic
     * block shape so existing projects need no value slot.
     */
    //% block="follow %object at %distance mm with speed gain %speedGain, turn gain %turnGain and decay %decay"
    //% group="Action"
    //% distance.defl=150
    //% speedGain.min=0.001 speedGain.max=2 speedGain.defl=0.6
    //% turnGain.min=-1 turnGain.max=1 turnGain.defl=0.15
    //% decay.min=0.001 decay.max=1 decay.defl=0.99
    //% weight=84
    export function follow(object: CapObject, distance: number, speedGain: number = 0.6, turnGain: number = 0.15, decay: number = 0.99): void {
        followObject(object, distance, speedGain, turnGain, decay);
    }

    /**
     * The last measured slant distance to the followed object in millimetres,
     * or 0 if it has never been detected.
     */
    //% block="follow distance"
    //% group="Vision"
    export function lastFollowDistance(): number {
        return followDistance;
    }

    // Head search pattern for lost object
    const SEARCH_Y: number[] = [15, -15, -15, 0, 15, 15, 0, -15, -15, 0];
    const SEARCH_P: number[] = [0, 0, -10, -10, -10, 3, 3, 3, 0, 0];
    const SCAN_WAIT_FRAMES = 25;
    let scanIndex = 0;
    let scanCounter = 0;
    let searchGain = 1;

    /**
     * Scan the head through the search pattern to reacquire an object.
     * @param object the object to search for
     */
    //% block="search for %object"
    //% group="Action"
    export function searchForObject(object: CapObject): void {
        cacheHead();
        if (scanCounter > 0) {
            scanCounter -= 1;
            let y = SEARCH_Y[scanIndex] * searchGain;
            let p = SEARCH_P[scanIndex] * searchGain;
            let nextYaw = clamp(currentYaw + y, -45, 45);
            let nextPitch = clamp(currentPitch + p, -45, 45);
            robotPuPro.servoStep(robotPuPro.ServoJoint.HeadYaw, nextYaw, 1);
            robotPuPro.servoStep(robotPuPro.ServoJoint.HeadPitch, nextPitch, 1);
            currentYaw = nextYaw;
            currentPitch = nextPitch;
            return;
        }
        scanCounter = SCAN_WAIT_FRAMES;
        scanIndex += 1;
        if (scanIndex >= SEARCH_Y.length) {
            scanIndex = 0;
            searchGain = Math.min(4, searchGain * 1.1);
        }
    }

}
