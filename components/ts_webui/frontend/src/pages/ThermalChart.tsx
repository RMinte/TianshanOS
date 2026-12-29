import {Fragment,type ReactNode} from 'react'

type Point={x:number,y:number}
type Sample={ts:number,eff:number|null,pred:number|null,predSmooth?:number|null}
type Segment={ts:number,val:number,item:Sample}[]
type Forecast={dt:number,temp:number,duty:number}
type Input={
 fan:{id:number,temp_stale?:boolean,temp_valid?:boolean,duty:number,predicted_temperature?:number},
 hist:{samples:Sample[]}, showPred:boolean,ttiHorizonOpts:{points:number[][],age_s:number,cur_duty:number}|null,
 isManualTemp:boolean,boxSize:{w:number,h:number}|null,english:boolean,
 span:number,forecast:number,gap:number,maxAge:number,unit:string
}
export function fanChartColors() {
    const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
    const cs = (typeof document !== 'undefined' && typeof getComputedStyle === 'function')
        ? getComputedStyle(document.documentElement)
        : null;
    const read = (name:string, fb:string) => {
        const v = cs ? cs.getPropertyValue(name).trim() : '';
        return v || fb;
    };
    return {
        isDark,
        grid: read('--chart-grid', isDark ? 'rgba(255,255,255,.18)' : 'rgba(15,28,48,.065)'),
        axisLine: read('--chart-axis-line', isDark ? 'rgba(255,255,255,.36)' : 'rgba(15,28,48,.13)'),
        stepArea: read('--chart-step-area', isDark ? 'rgba(255,255,255,.075)' : 'rgba(15,28,48,.055)'),
        stepLine: read('--chart-step-line', isDark ? 'rgba(255,255,255,.32)' : 'rgba(15,28,48,.24)'),
        label: read('--chart-label', isDark ? '#c4cbc8' : '#4b5560'),
        label2: read('--chart-label-2', isDark ? '#d6dcd9' : '#3b444e'),
        labelStrong: read('--chart-label-strong', isDark ? '#f2f4f3' : '#1d1d1f'),
        halo: read('--chart-halo', isDark ? 'rgba(13,15,15,.92)' : 'rgba(246,248,252,.92)'),
        dotStroke: read('--chart-dot-stroke', isDark ? '#111414' : '#fff'),
        accent: read('--chart-accent', isDark ? '#4da3ff' : '#007aff'),
        accentLabel: read('--chart-accent-label', isDark ? '#78beff' : '#0064d2'),
        pred: read('--chart-pred', isDark ? '#ffad33' : '#ff9500'),
        predLabel: read('--chart-pred-label', isDark ? '#ffba4d' : '#944b00'),
        accentFillOp: isDark ? '0.24' : '0.16',
        predTtiFillOp: isDark ? '0.18' : '0.095',
        predSmartFillOp: isDark ? '0.18' : '0.105'
    };
}
function monotoneSplinePath(pts:Point[]) {
    const n = pts.length;
    if (!n) return '';
    if (n === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    if (n === 2) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
    const dx = new Array(n - 1), dy = new Array(n - 1), m = new Array(n - 1);
    for (let i = 0; i < n - 1; i++) {
        dx[i] = Math.max(0.001, pts[i + 1].x - pts[i].x);
        dy[i] = pts[i + 1].y - pts[i].y;
        m[i] = dy[i] / dx[i];
    }
    const t = new Array(n);
    t[0] = m[0];
    t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
        if (m[i - 1] * m[i] <= 0) t[i] = 0;
        else {
            const w1 = dx[i - 1] + 2 * dx[i], w2 = 2 * dx[i - 1] + dx[i];
            t[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
        }
    }
    let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
        const c1x = pts[i].x + dx[i] / 3;
        const c1y = pts[i].y + (t[i] * dx[i]) / 3;
        const c2x = pts[i + 1].x - dx[i] / 3;
        const c2y = pts[i + 1].y - (t[i + 1] * dx[i]) / 3;
        d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
    }
    return d;
}

function splitThermalSegments(items:Sample[], getTs:(s:Sample)=>number, getVal:(s:Sample)=>number|null, gap:number) {
    const segs = [];
    let cur:Segment = [];
    for (const item of items) {
        const v = getVal(item);
        const ts = getTs(item);
        if (v === null || !Number.isFinite(v)) {
            if (cur.length) { segs.push(cur); cur = []; }
            continue;
        }
        if (cur.length && ts - cur[cur.length - 1].ts > gap) {
            segs.push(cur);
            cur = [];
        }
        cur.push({ ts, val: v, item });
    }
    if (cur.length) segs.push(cur);
    return segs;
}

function fmtHorizonLabel(sec:number,english:boolean) {
    const s = Math.round(sec);
    if (s >= 60 && s % 60 === 0) return `+${s / 60}${english ? " min" : "m"}`;
    return `+${s}${english ? " s" : "s"}`;
}

export function thermalChart({fan,hist,showPred,ttiHorizonOpts,isManualTemp,boxSize,english,span,forecast,gap,maxAge,unit}:Input){
    const samples = hist.samples;
    let lastValid = null;
    for (let i = samples.length - 1; i >= 0; i--) {
        if (samples[i].eff !== null) { lastValid = samples[i]; break; }
    }
    if (!lastValid) return null;
    const isStale = fan.temp_stale === true || fan.temp_valid === false || samples[samples.length - 1].eff === null;
    const now = Math.max(Date.now(), lastValid.ts);
    const curEff = lastValid.eff;
    if(curEff===null)return null;

    // 校验 TTI 未来视窗轨迹（最多截到 180s / +3m；超时 >= 15s 仅隐藏轨迹，绝不篡改底层状态）
    let ttiFuturePts:Forecast[] = [];
    let ttiHorizonMaxS = 0;
    if (ttiHorizonOpts && Array.isArray(ttiHorizonOpts.points) && ttiHorizonOpts.points.length >= 2 && !isStale) {
        const ageS = Number(ttiHorizonOpts.age_s);
        if (Number.isFinite(ageS) && ageS >= 0 && ageS < maxAge) {
            const shifted = [];
            let rawMaxDt = 0;
            for (const item of ttiHorizonOpts.points) {
                if (!Array.isArray(item) || item.length < 3) continue;
                const rawDt = Number(item[0]);
                if (Number.isFinite(rawDt) && rawDt > rawMaxDt) rawMaxDt = rawDt;
                const dt = rawDt - ageS;
                const tc = Number(item[1]);
                const dp = Math.max(0, Math.min(100, Number(item[2])));
                if (Number.isFinite(dt) && Number.isFinite(tc) && Number.isFinite(dp) && dt > 0 && dt <= 180) {
                    shifted.push({ dt, temp: tc, duty: dp });
                }
            }
            shifted.sort((a, b) => a.dt - b.dt);
            if (shifted.length >= 1) {
                const startDuty = Number.isFinite(ttiHorizonOpts.cur_duty) ? ttiHorizonOpts.cur_duty : (Number.isFinite(fan.duty) ? fan.duty : shifted[0].duty);
                ttiFuturePts = [{ dt: 0, temp: curEff, duty: startDuty }, ...shifted];
                ttiHorizonMaxS = Math.min(180, Math.max(60, Math.ceil(Math.min(180, rawMaxDt) / 30) * 30));
            }
        }
    }
    const useTtiChart = Boolean(ttiFuturePts && ttiFuturePts.length >= 2);

    const curPred = !useTtiChart && !isStale && typeof fan.predicted_temperature === 'number' && Number.isFinite(fan.predicted_temperature)
        ? Math.max(15, Math.min(105, fan.predicted_temperature))
        : (!useTtiChart && !isStale ? lastValid.pred : null);
    const hasSmartPred = Boolean(!useTtiChart && showPred && curPred !== null && Number.isFinite(curPred));
    const hasFuture = useTtiChart || hasSmartPred;

    const tMin = now - span;
    const vbW = Math.max(200, Math.round(boxSize?.w || 420));
    const vbH = Math.max(120, Math.round(boxSize?.h || 168));
    const x0 = 34, xEnd = vbW - 14, yTop = 18, yBot = vbH - 30;
    const xAxisY = vbH - 10;
    const clipH = vbH - 18;
    let xNow:number, mapHistX:(ts:number)=>number, mapFutX:(dt:number)=>number;
    if (useTtiChart) {
        xNow = x0 + (xEnd - x0) / 3;
        mapHistX = ts => x0 + ((ts - tMin) / span) * (xNow - x0);
        mapFutX = dt => xNow + (Math.max(0, Math.min(ttiHorizonMaxS, dt)) / ttiHorizonMaxS) * (xEnd - xNow);
    } else {
        const tMax = hasSmartPred ? now + forecast : now;
        const spanMs = tMax - tMin;
        mapHistX = ts => x0 + ((ts - tMin) / spanMs) * (xEnd - x0);
        xNow = mapHistX(now);
        mapFutX = () => xNow;
    }

    const effWindow = samples.filter(s => s.ts >= tMin - 2000);
    const effSegs = splitThermalSegments(effWindow, s => s.ts, s => s.eff,gap);
    if (!effSegs.length) return null;

    const predWindow = hasSmartPred ? samples.filter(s => (s.ts + forecast) >= tMin - 2000) : [];
    const predSegsRaw = hasSmartPred ? splitThermalSegments(predWindow, s => s.ts + forecast, s => (s.eff !== null ? (s.predSmooth ?? s.pred) : null),gap) : [];
    const predSegs = predSegsRaw.map(seg => seg.map((p, i) => {
        if (i === 0 || i === seg.length - 1) return p;
        return { ...p, val: 0.25 * seg[i - 1].val + 0.5 * p.val + 0.25 * seg[i + 1].val };
    }));

    const allVals = effSegs.flatMap(seg => seg.map(p => p.val))
        .concat(predSegs.flatMap(seg => seg.map(p => p.val)))
        .concat(useTtiChart ? ttiFuturePts.map(p => p.temp) : []);
    if (!allVals.length) allVals.push(curEff);
    const dataMin = Math.min(...allVals);
    const dataMax = Math.max(...allVals);
    const minV = Math.floor(dataMin) - 4;
    const neededSpan = Math.max(15, Math.ceil(dataMax - minV + 2));
    const stepV = Math.max(5, Math.ceil(neededSpan / 15) * 5);
    const maxV = minV + stepV * 3;
    const mapY = (v:number) => yBot - ((v - minV) / (maxV - minV)) * (yBot - yTop);

    const cc = fanChartColors();
    const gridTicks = [maxV, minV + stepV * 2, minV + stepV, minV];
    const grid = gridTicks.map(v => {
        const y = mapY(v).toFixed(1);
        return <Fragment key={v}><line x1={x0} y1={y} x2={xEnd} y2={y} stroke={cc.grid} strokeWidth="1"/><text x={x0 - 5} y={(Number(y) + 3.5).toFixed(1)} textAnchor="end">{v.toFixed(0)}°</text></Fragment>;
    });

    const gid = `fan-g-${fan.id}`;
    const effArea:ReactNode[] = [];
    const effStroke:ReactNode[] = [];
    let effLastPt = null;
    for (const seg of effSegs) {
        const pts = seg.map(p => ({ x: Math.max(x0, Math.min(xNow, mapHistX(p.ts))), y: mapY(p.val) }));
        if (pts.length === 1) pts.unshift({ x: Math.max(x0, pts[0].x - 4), y: pts[0].y });
        const d = monotoneSplinePath(pts);
        const firstX = pts[0].x.toFixed(1);
        const lastPt = pts[pts.length - 1];
        effArea.push(<Fragment key={effArea.length}><path d={`${d} L${lastPt.x.toFixed(1)},${yBot} L${firstX},${yBot} Z`} fill={`url(#${gid}-a)`}/></Fragment>);
        effStroke.push(<Fragment key={effStroke.length}><path d={d} fill="none" stroke={cc.accent} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/></Fragment>);
        effLastPt = lastPt;
    }
    const effDot:ReactNode[] = [];
    if (!isStale && effLastPt && (now - lastValid.ts) <= gap) {
        const effLabelY = effLastPt.y < 30 ? (effLastPt.y + 17) : (effLastPt.y - 10);
        const effLabelX = effLastPt.x - (hasFuture ? 6 : 4);
        const effColor = isManualTemp ? cc.predLabel : cc.accentLabel;
        effDot.push(<Fragment key={effDot.length}><circle cx={effLastPt.x.toFixed(1)} cy={effLastPt.y.toFixed(1)} r="6.5" fill={cc.accent} fillOpacity="0.14"/>
            <circle cx={effLastPt.x.toFixed(1)} cy={effLastPt.y.toFixed(1)} r="3.4" fill={cc.accent} stroke={cc.dotStroke} strokeWidth="1.8"/>
            {Number.isFinite(curEff)&&<text x={effLabelX.toFixed(1)} y={effLabelY.toFixed(1)} fontFamily="-apple-system,SF Mono,monospace" fontSize="11" fontWeight="600" fill={effColor} stroke={cc.halo} strokeWidth="3.5" paintOrder="stroke" textAnchor="end">{curEff.toFixed(1)}{unit}</text>}</Fragment>);
    }

    const ttiStep:ReactNode[] = [];
    const pred:ReactNode[] = [];
    if (useTtiChart) {
        const stepBandH = (yBot - yTop) * 0.42;
        const mapDutyY = (d:number) => yBot - (Math.max(0, Math.min(100, d)) / 100) * stepBandH;
        const stepPts = ttiFuturePts.map(p => ({ x: mapFutX(p.dt), y: mapDutyY(p.duty), duty: p.duty, dt: p.dt }));
        let stepLineD = `M${stepPts[0].x.toFixed(1)},${stepPts[0].y.toFixed(1)}`;
        let peakSeg = null;
        let minStepDuty = stepPts[0].duty, maxStepDuty = stepPts[0].duty;
        for (let i = 1; i < stepPts.length; i++) {
            const prevX = stepPts[i - 1].x;
            const curX = stepPts[i].x;
            const curY = stepPts[i].y;
            const dVal = stepPts[i].duty;
            if (dVal < minStepDuty) minStepDuty = dVal;
            if (dVal > maxStepDuty) {
                maxStepDuty = dVal;
                peakSeg = { xMid: (prevX + curX) / 2, y: curY, duty: dVal, w: curX - prevX };
            }
            stepLineD += ` L${prevX.toFixed(1)},${curY.toFixed(1)} L${curX.toFixed(1)},${curY.toFixed(1)}`;
        }
        const stepAreaD = `${stepLineD} L${stepPts[stepPts.length - 1].x.toFixed(1)},${yBot} L${stepPts[0].x.toFixed(1)},${yBot} Z`;
        ttiStep.push(<Fragment key={ttiStep.length}><path className="fan-tti-step-area" d={stepAreaD} fill={cc.stepArea}/>
            <path className="fan-tti-step-line" d={stepLineD} fill="none" stroke={cc.stepLine} strokeWidth="1.2" strokeLinejoin="round"/></Fragment>);

        const futTempPts = ttiFuturePts.map(p => ({ x: mapFutX(p.dt), y: mapY(p.temp) }));
        const futD = monotoneSplinePath(futTempPts);
        const futLast = futTempPts[futTempPts.length - 1];
        const futLastVal = ttiFuturePts[ttiFuturePts.length - 1].temp;
        const futAreaD = `${futD} L${futLast.x.toFixed(1)},${yBot} L${futTempPts[0].x.toFixed(1)},${yBot} Z`;
        const futLabelY = futLast.y < 30 ? (futLast.y + 17) : (futLast.y - 10);
        if (peakSeg && (maxStepDuty - minStepDuty) >= 3 && peakSeg.w >= 26) {
            const nearTempPt = futTempPts.reduce((best, p) => Math.abs(p.x - peakSeg.xMid) < Math.abs(best.x - peakSeg.xMid) ? p : best, futTempPts[0]);
            const lblY = (nearTempPt && Math.abs(nearTempPt.y - (peakSeg.y - 5)) < 14) ? (peakSeg.y + 12) : (peakSeg.y - 4.5);
            ttiStep.push(<Fragment key={ttiStep.length}><text x={peakSeg.xMid.toFixed(1)} y={lblY.toFixed(1)} fontFamily="-apple-system,SF Mono,monospace" fontSize="10" fontWeight="500" fill={cc.label} stroke={cc.halo} strokeWidth="2.8" paintOrder="stroke" textAnchor="middle">{Math.round(peakSeg.duty)}%</text></Fragment>);
        }
        pred.push(<Fragment key={pred.length}><path d={futAreaD} fill={`url(#${gid}-tf)`}/>
            <path className="fan-tti-pred-line" d={futD} fill="none" stroke={cc.pred} strokeWidth="1.9" strokeOpacity="0.92" strokeDasharray="4 3" strokeLinecap="round"/>
            <circle cx={futLast.x.toFixed(1)} cy={futLast.y.toFixed(1)} r="6.5" fill={cc.pred} fillOpacity="0.14"/>
            <circle cx={futLast.x.toFixed(1)} cy={futLast.y.toFixed(1)} r="3.2" fill={cc.pred} stroke={cc.dotStroke} strokeWidth="1.8"/>
            <text x={(futLast.x - 4).toFixed(1)} y={futLabelY.toFixed(1)} fontFamily="-apple-system,SF Mono,monospace" fontSize="11" fontWeight="600" fill={cc.predLabel} stroke={cc.halo} strokeWidth="3.5" paintOrder="stroke" textAnchor="end">{futLastVal.toFixed(1)}{unit}</text></Fragment>);
    } else if (hasSmartPred && predSegs.length) {
        let predLastPt = null;
        let predFirstX = Infinity;
        let predFirstPt = null;
        for (const seg of predSegs) {
            const pts = seg.map(p => ({ x: Math.max(x0, Math.min(xEnd, mapHistX(p.ts))), y: mapY(p.val) }));
            if (pts[0].x < predFirstX) { predFirstX = pts[0].x; predFirstPt = pts[0]; }
            const d = pts.length >= 2 ? monotoneSplinePath(pts) : '';
            const firstPt = pts[0];
            const lastPt = pts[pts.length - 1];
            if (d) {
                const areaD = `${d} L${lastPt.x.toFixed(1)},${yBot} L${firstPt.x.toFixed(1)},${yBot} Z`;
                pred.push(<Fragment key={pred.length}><path d={areaD} fill={`url(#${gid}-pf)`} clipPath={`url(#${gid}-cr)`}/>
            <path d={d} fill="none" stroke={cc.pred} strokeWidth="1.4" strokeOpacity="0.44" strokeDasharray="3 3" strokeLinecap="round" clipPath={`url(#${gid}-cl)`}/>
            <path d={d} fill="none" stroke={cc.pred} strokeWidth="1.9" strokeOpacity="0.92" strokeDasharray="4 3" strokeLinecap="round" clipPath={`url(#${gid}-cr)`}/></Fragment>);
            }
            predLastPt = lastPt;
        }
        if (effLastPt && predFirstPt && predFirstPt.x > xNow + 2) {
            pred.unshift(<Fragment key={pred.length}><line x1={effLastPt.x.toFixed(1)} y1={effLastPt.y.toFixed(1)} x2={predFirstPt.x.toFixed(1)} y2={predFirstPt.y.toFixed(1)} stroke={cc.pred} strokeWidth="1.2" strokeOpacity="0.24" strokeDasharray="2 3" strokeLinecap="round"/></Fragment>);
        }
        if (predLastPt && curPred!==null) {
            const labelY = predLastPt.y < 30 ? (predLastPt.y + 17) : (predLastPt.y - 10);
            pred.push(<Fragment key={pred.length}><circle cx={predLastPt.x.toFixed(1)} cy={predLastPt.y.toFixed(1)} r="6.5" fill={cc.pred} fillOpacity="0.14"/>
            <circle cx={predLastPt.x.toFixed(1)} cy={predLastPt.y.toFixed(1)} r="3.2" fill={cc.pred} stroke={cc.dotStroke} strokeWidth="1.8"/>
            <text x={(predLastPt.x - 4).toFixed(1)} y={labelY.toFixed(1)} fontFamily="-apple-system,SF Mono,monospace" fontSize="11" fontWeight="600" fill={cc.predLabel} stroke={cc.halo} strokeWidth="3.5" paintOrder="stroke" textAnchor="end">{curPred.toFixed(1)}{unit}</text></Fragment>);
        }
    }

    const lblNow = t('fanPage.chartNow');
    const lblSmartPred = t('fanPage.chartForecast');
    const xAxis:ReactNode[] = [];
    if (useTtiChart) {
        const xMidFut = (xNow + xEnd) / 2;
        xAxis.push(<Fragment key={xAxis.length}><text x={x0} y={xAxisY} textAnchor="start">{english ? "-60 s" : "-60s"}</text>
            <text x={xNow.toFixed(1)} y={xAxisY} textAnchor="middle" fill={cc.labelStrong} fontWeight="600">{lblNow}</text>
            <text x={xMidFut.toFixed(1)} y={xAxisY} textAnchor="middle">{fmtHorizonLabel(ttiHorizonMaxS / 2,english)}</text>
            <text x={xEnd} y={xAxisY} textAnchor="end" fill={cc.label2}>{fmtHorizonLabel(ttiHorizonMaxS,english)}</text></Fragment>);
    } else {
        const xMid30 = mapHistX(now - 30000);
        xAxis.push(<Fragment key={xAxis.length}><text x={x0} y={xAxisY} textAnchor="start">{english ? "-60 s" : "-60s"}</text>
            <text x={xMid30.toFixed(0)} y={xAxisY} textAnchor="middle">{english ? "-30 s" : "-30s"}</text>
            <text x={xNow.toFixed(1)} y={xAxisY} textAnchor={hasSmartPred ? 'middle' : 'end'} fill={cc.labelStrong} fontWeight="600">{lblNow}</text>
            {hasSmartPred&&<text x={xEnd} y={xAxisY} textAnchor="end" fill={cc.label2}>{lblSmartPred}</text>}</Fragment>);
    }

    const kind=useTtiChart?'tti':hasSmartPred?'smart':'measured'
    return <div className="fan-plot" key={kind} data-chart-kind={kind}><svg viewBox={`0 0 ${vbW} ${vbH}`} data-vb-w={vbW} data-vb-h={vbH} role="img" aria-label={t('fanPage.tempSourceLabel')}>
        <defs>
         <linearGradient id={`${gid}-a`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={cc.accent} stopOpacity={cc.accentFillOp}/><stop offset="100%" stopColor={cc.accent} stopOpacity="0"/></linearGradient>
         {useTtiChart&&<linearGradient id={`${gid}-tf`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={cc.pred} stopOpacity={cc.predTtiFillOp}/><stop offset="100%" stopColor={cc.pred} stopOpacity="0"/></linearGradient>}
         {hasSmartPred&&<>
          <linearGradient id={`${gid}-pf`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={cc.pred} stopOpacity={cc.predSmartFillOp}/><stop offset="100%" stopColor={cc.pred} stopOpacity="0"/></linearGradient>
          <clipPath id={`${gid}-cl`}><rect x={x0} y="0" width={Math.max(0, xNow - x0).toFixed(1)} height={clipH}/></clipPath>
          <clipPath id={`${gid}-cr`}><rect x={xNow.toFixed(1)} y="0" width={Math.max(0, xEnd - xNow + 12).toFixed(1)} height={clipH}/></clipPath>
         </>}
        </defs>
        <g fontFamily="-apple-system,SF Mono,monospace" fontSize="10.5" fill={cc.label}>{grid}</g>
        {hasFuture&&<line x1={xNow.toFixed(1)} y1="12" x2={xNow.toFixed(1)} y2={yBot + 2} stroke={cc.axisLine} strokeWidth="1" strokeDasharray="2.5 2.5"/>}
        {ttiStep}{effArea}{pred}{effStroke}{effDot}
        <g fontFamily="-apple-system,SF Mono,monospace" fontSize="10.5" fill={cc.label}>{xAxis}</g></svg></div>
}
