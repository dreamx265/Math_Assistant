/* ============================================================
   数学可视化教学辅助系统
   ============================================================ */
//注册 arccot 反余切函数 值域 (0, π)
math.import({
    // 反三角函数
    arccot: function (x) {
      return math.pi / 2 - math.atan(x);
    },
    arcsec: function (x) {
      return math.acos(1 / x);
    },
    arccsc: function (x) {
      return math.asin(1 / x);
    },
    // 单位阶跃函数 u(t)，t>0=1；t<0=0；t=0取0.5
    u: function(t) {
      if (t > 0) return 1;
      if (t < 0) return 0;
      return 0.5;
    },
    heaviside: function(t) { //阶跃别名
      if (t > 0) return 1;
      if (t < 0) return 0;
      return 0.5;
    },
    // 符号函数 sgn(x)
    sgn: function(x) {
      if(x > 0) return 1;
      if(x < 0) return -1;
      return 0;
    },
    signum: function(x) { //符号函数别名
      if(x > 0) return 1;
      if(x < 0) return -1;
      return 0;
    }
  });

(function () {
  'use strict';

  // ========== 全局状态 ==========
  const state = {
    mode: '2d',           // 当前模式 '2d' | '3d'
    traces2d: [],         // 2D 绘图轨迹列表
    traces3d: [],         // 3D 绘图轨迹列表
    nextColorIdx: 0,
    explicitSurfaces: [], // 显式曲面元数据列表（用于切平面/法向量计算）
  };

  const COLORS = [
    '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728',
    '#9467bd', '#8c564b', '#e377c2', '#7f7f7f',
    '#bcbd22', '#17becf'
  ];

  // ========== DOM 引用 ==========
  const $ = (id) => document.getElementById(id);
  const plotContainer = $('plotContainer');

  // ========== 工具函数 ==========

  /** 设置状态栏文本 */
  function setStatus(msg) {
    $('statusBar').textContent = msg;
  }

  /** 显示错误提示（中文） */
  function showError(msg) {
    const box = $('errorBox');
    box.textContent = '❌ ' + msg;
    box.classList.remove('hidden');
    setStatus('出错：' + msg);
  }

  /** 清除错误提示 */
  function clearError() {
    $('errorBox').classList.add('hidden');
  }

  /** 获取下一个颜色 */
  function nextColor() {
    return COLORS[state.nextColorIdx++ % COLORS.length];
  }

  /** 预处理表达式，兼容常见写法 */
  function preprocessExpr(expr) {
    let s = String(expr).trim();
    // ln -> log (math.js 中 log 是自然对数)
    s = s.replace(/\bln\b/g, 'log');
    // π 常量
    s = s.replace(/\bpi\b/gi, 'pi');
    // ^ 已经是 math.js 的幂运算符，保留
    return s;
  }

  /**
   * 编译并校验数学表达式
   * @param {string} expr 表达式字符串
   * @returns {{ok: boolean, compiled?: object, error?: string}}
   */
  function compileExpr(expr) {
    if (!expr || !expr.trim()) {
      return { ok: false, error: '表达式不能为空' };
    }
    try {
      const processed = preprocessExpr(expr);
      const compiled = math.compile(processed);
      // 尝试用测试值求值，提前发现错误
      const testScope = { x: 1, y: 1, z: 1, t: 1, theta: 1, u: 1, v: 1 };
      compiled.evaluate(testScope);
      return { ok: true, compiled };
    } catch (e) {
      let msg = e.message || String(e);
      // 将常见英文错误翻译为中文
      if (msg.includes('Undefined symbol')) {
        msg = '表达式中包含未定义的符号或函数';
      } else if (msg.includes('Unexpected')) {
        msg = '表达式语法错误，请检查括号和运算符';
      } else if (msg.includes('Number expected')) {
        msg = '表达式中存在不合法的数字';
      } else if (msg.includes('Operator')) {
        msg = '运算符使用错误';
      }
      return { ok: false, error: msg };
    }
  }

  /** 生成等间距数组 */
  function linspace(min, max, n) {
    const arr = new Array(n);
    const step = (max - min) / (n - 1);
    for (let i = 0; i < n; i++) {
      arr[i] = min + i * step;
    }
    return arr;
  }

  // ========== 模式切换 ==========
  function switchMode(mode) {
    state.mode = mode;
    $('mode2d').classList.toggle('active', mode === '2d');
    $('mode3d').classList.toggle('active', mode === '3d');
    $('funcInput2d').classList.toggle('hidden', mode !== '2d');
    $('funcInput3d').classList.toggle('hidden', mode !== '3d');
    $('preset2d').classList.toggle('hidden', mode !== '2d');
    $('preset3d').classList.toggle('hidden', mode !== '3d');
    $('viewPresetRow').classList.toggle('hidden', mode !== '3d');
    $('analysisPanel').classList.toggle('hidden', mode !== '3d');
    clearError();
    renderPlot();
    setStatus(mode === '2d' ? '已切换到 2D 模式' : '已切换到 3D 模式');
  }

  // ========== 2D 绘图 ==========

  /** 处理 2D 表达式类型切换 */
  function onExprType2dChange() {
    const type = $('exprType2d').value;
    $('row-explicit').classList.toggle('hidden', type !== 'explicit');
    $('row-polar').classList.toggle('hidden', type !== 'polar');
    $('row-parametric').classList.toggle('hidden', type !== 'parametric');
    $('row-implicit').classList.toggle('hidden', type !== 'implicit');
  }

  /** 添加 2D 函数 */
  function addFunction2d() {
    clearError();
    const type = $('exprType2d').value;
    const xMin = parseFloat($('range2dMin').value);
    const xMax = parseFloat($('range2dMax').value);
    const color = $('lineColor').value || nextColor();
    const width = parseInt($('lineWidth').value, 10);
    const opacity = parseFloat($('opacity').value);

    if (isNaN(xMin) || isNaN(xMax) || xMin >= xMax) {
      showError('范围设置无效，请确保最小值小于最大值');
      return;
    }

    const n = 800; // 采样点数

    try {
      if (type === 'explicit') {
        const expr = $('exprY').value;
        const result = compileExpr(expr);
        if (!result.ok) { showError(result.error); return; }
        const xs = linspace(xMin, xMax, n);
        const ys = [];
        for (const x of xs) {
          try {
            const v = result.compiled.evaluate({ x });
            ys.push(typeof v === 'number' && isFinite(v) ? v : null);
          } catch { ys.push(null); }
        }
        state.traces2d.push({
          type: 'scatter',
          mode: 'lines',
          x: xs,
          y: ys,
          name: 'y = ' + expr,
          line: { color, width },
          opacity,
        });
        // 积分区域填充
        if ($('fillIntegral').checked) {
          state.traces2d.push({
            type: 'scatter',
            mode: 'lines',
            x: xs.concat(xs.slice().reverse()),
            y: ys.concat(new Array(ys.length).fill(0)),
            fill: 'toself',
            fillcolor: color + '33',
            line: { width: 0 },
            name: '积分区域 ∫' + expr + 'dx',
            showlegend: false,
            hoverinfo: 'skip',
          });
        }
        // 动态标注
        if ($('showAnnotation').checked) {
          const midIdx = Math.floor(xs.length / 2);
          state.traces2d.push({
            type: 'scatter',
            mode: 'markers+text',
            x: [xs[midIdx]],
            y: [ys[midIdx]],
            text: ['y=' + expr],
            textposition: 'top center',
            marker: { size: 6, color: color },
            name: '标注',
            showlegend: false,
            hoverinfo: 'skip',
          });
        }
        setStatus('已绘制：y = ' + expr);

      } else if (type === 'polar') {
        const expr = $('exprR').value;
        const result = compileExpr(expr);
        if (!result.ok) { showError(result.error); return; }
        const thetas = linspace(0, 2 * Math.PI, n);
        const xs = [], ys = [];
        for (const theta of thetas) {
          try {
            const r = result.compiled.evaluate({ theta });
            if (typeof r === 'number' && isFinite(r)) {
              xs.push(r * Math.cos(theta));
              ys.push(r * Math.sin(theta));
            } else { xs.push(null); ys.push(null); }
          } catch { xs.push(null); ys.push(null); }
        }
        state.traces2d.push({
          type: 'scatter',
          mode: 'lines',
          x: xs,
          y: ys,
          name: 'r = ' + expr,
          line: { color, width },
          opacity,
        });
        setStatus('已绘制极坐标：r = ' + expr);

      } else if (type === 'parametric') {
        const exprX = $('exprXt').value;
        const exprY = $('exprYt').value;
        const resX = compileExpr(exprX);
        const resY = compileExpr(exprY);
        if (!resX.ok) { showError('x(t) 错误：' + resX.error); return; }
        if (!resY.ok) { showError('y(t) 错误：' + resY.error); return; }
        const ts = linspace(xMin, xMax, n);
        const xs = [], ys = [];
        for (const t of ts) {
          try {
            const xv = resX.compiled.evaluate({ t });
            const yv = resY.compiled.evaluate({ t });
            xs.push(isFinite(xv) ? xv : null);
            ys.push(isFinite(yv) ? yv : null);
          } catch { xs.push(null); ys.push(null); }
        }
        state.traces2d.push({
          type: 'scatter',
          mode: 'lines',
          x: xs,
          y: ys,
          name: 'x(t)=' + exprX + ', y(t)=' + exprY,
          line: { color, width },
          opacity,
        });
        setStatus('已绘制参数方程');

      } else if (type === 'implicit') {
        const expr = $('exprImplicit').value;
        const result = compileExpr(expr);
        if (!result.ok) { showError(result.error); return; }
        const gridN = 200;
        const xs = linspace(xMin, xMax, gridN);
        const ys = linspace(xMin, xMax, gridN);
        const z = [];
        for (let i = 0; i < gridN; i++) {
          const row = [];
          for (let j = 0; j < gridN; j++) {
            try {
              const v = result.compiled.evaluate({ x: xs[j], y: ys[i] });
              row.push(isFinite(v) ? v : null);
            } catch { row.push(null); }
          }
          z.push(row);
        }
        // 【修复】隐函数使用 constraint 等值线模式绘制 F(x,y)=0
        state.traces2d.push({
          type: 'contour',
          x: xs,
          y: ys,
          z: z,
          contours: {
            type: 'constraint',
            operation: '=',
            value: 0,
            coloring: 'lines',
            showlines: true,
          },
          line: { color, width },
          opacity,
          name: 'F(x,y)=0: ' + expr,
          showscale: false,
        });
        setStatus('已绘制隐函数：' + expr);
      }

      updateFuncList();
      renderPlot();
    } catch (e) {
      showError('绘图时发生错误：' + (e.message || e));
    }
  }

  /** 清空 2D */
  function clear2d() {
    state.traces2d = [];
    updateFuncList();
    renderPlot();
    setStatus('已清空 2D 图形');
  }

  // ========== 3D 绘图 ==========

  /** 处理 3D 曲面类型切换 */
  function onSurfTypeChange() {
    const type = $('surfType3d').value;
    $('row-surf-explicit').classList.toggle('hidden', type !== 'explicit');
    $('row-surf-parametric').classList.toggle('hidden', type !== 'parametric');
    $('row-surf-quadric').classList.toggle('hidden', type !== 'quadric');
    $('row-surf-rotation').classList.toggle('hidden', type !== 'rotation');
  }

  /** 生成网格矩阵 */
  function meshgrid(xs, ys) {
    const nx = xs.length, ny = ys.length;
    const X = [], Y = [];
    for (let i = 0; i < ny; i++) {
      const rx = [], ry = [];
      for (let j = 0; j < nx; j++) {
        rx.push(xs[j]);
        ry.push(ys[i]);
      }
      X.push(rx);
      Y.push(ry);
    }
    return { X, Y };
  }

  /** 绘制 3D 曲面 */
  function addSurface3d() {
    clearError();
    const type = $('surfType3d').value;
    const xMin = parseFloat($('range3dXmin').value);
    const xMax = parseFloat($('range3dXmax').value);
    const yMin = parseFloat($('range3dYmin').value);
    const yMax = parseFloat($('range3dYmax').value);
    const density = parseInt($('gridDensity').value, 10) || 50;
    const color = $('lineColor').value;
    const opacity = parseFloat($('opacity').value);

    if (isNaN(xMin) || isNaN(xMax) || xMin >= xMax) {
      showError('x 范围无效');
      return;
    }
    if (isNaN(yMin) || isNaN(yMax) || yMin >= yMax) {
      showError('y 范围无效');
      return;
    }

    try {
      const coordSys = $('coordSystem').value;

      if (type === 'explicit') {
        const expr = $('exprZ').value;
        const result = compileExpr(expr);
        if (!result.ok) { showError(result.error); return; }
        const xs = linspace(xMin, xMax, density);
        const ys = linspace(yMin, yMax, density);
        const { X, Y } = meshgrid(xs, ys);
        const Z = [];
        for (let i = 0; i < density; i++) {
          const row = [];
          for (let j = 0; j < density; j++) {
            try {
              let xv = X[i][j], yv = Y[i][j];
              // 坐标变换
              if (coordSys === 'cylindrical') {
                const r = xv, theta = yv;
                xv = r * Math.cos(theta);
                yv = r * Math.sin(theta);
              } else if (coordSys === 'spherical') {
                const rho = xv, theta = yv;
                xv = rho * Math.sin(theta);
                yv = rho * Math.cos(theta);
              }
              const v = result.compiled.evaluate({ x: xv, y: yv });
              row.push(isFinite(v) ? v : null);
            } catch { row.push(null); }
          }
          Z.push(row);
        }
        const trace = {
          type: 'surface',
          x: xs,
          y: ys,
          z: Z,
          name: 'z = ' + expr,
          colorscale: 'Viridis',
          opacity,
          showscale: true,
          contours: {
            z: { show: true, usecolormap: true, highlightcolor: '#fff', project: { z: true } }
          },
        };
        state.traces3d.push(trace);
        state.explicitSurfaces.push({ expr, compiled: result.compiled, coordSys, xs, ys, Z });
        setStatus('已绘制曲面：z = ' + expr);

      } else if (type === 'parametric') {
        const ex = $('exprXu').value;
        const ey = $('exprYu').value;
        const ez = $('exprZu').value;
        const rx = compileExpr(ex), ry = compileExpr(ey), rz = compileExpr(ez);
        if (!rx.ok) { showError('x(u,v) 错误：' + rx.error); return; }
        if (!ry.ok) { showError('y(u,v) 错误：' + ry.error); return; }
        if (!rz.ok) { showError('z(u,v) 错误：' + rz.error); return; }
        const us = linspace(xMin, xMax, density);
        const vs = linspace(yMin, yMax, density);
        const X = [], Y = [], Z = [];
        for (let i = 0; i < density; i++) {
          const rx_row = [], ry_row = [], rz_row = [];
          for (let j = 0; j < density; j++) {
            try {
              const xv = rx.compiled.evaluate({ u: us[j], v: vs[i] });
              const yv = ry.compiled.evaluate({ u: us[j], v: vs[i] });
              const zv = rz.compiled.evaluate({ u: us[j], v: vs[i] });
              rx_row.push(isFinite(xv) ? xv : null);
              ry_row.push(isFinite(yv) ? yv : null);
              rz_row.push(isFinite(zv) ? zv : null);
            } catch { rx_row.push(null); ry_row.push(null); rz_row.push(null); }
          }
          X.push(rx_row); Y.push(ry_row); Z.push(rz_row);
        }
        state.traces3d.push({
          type: 'surface',
          x: X, y: Y, z: Z,
          name: '参数曲面',
          colorscale: 'Viridis',
          opacity,
          showscale: true,
        });
        setStatus('已绘制参数曲面');

      } else if (type === 'quadric') {
        const q = $('quadricSelect').value;
        addQuadricSurface(q, opacity);

      } else if (type === 'rotation') {
        const expr = $('rotationExpr').value;
        const axis = $('rotationAxis').value;
        const result = compileExpr(expr);
        if (!result.ok) { showError(result.error); return; }
        addRotationSurface(result.compiled, axis, xMin, xMax, density, opacity);
        setStatus('已绘制旋转曲面');
      }

      updateFuncList();
      renderPlot();
    } catch (e) {
      showError('绘图时发生错误：' + (e.message || e));
    }
  }

  /** 添加二次曲面 */
  function addQuadricSurface(name, opacity) {
    const n = 60;
    const R = 2; // 默认半径
    let X, Y, Z, title;

    if (name === 'sphere') {
      const us = linspace(0, 2 * Math.PI, n);
      const vs = linspace(0, Math.PI, n);
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          rx.push(R * Math.sin(vs[i]) * Math.cos(us[j]));
          ry.push(R * Math.sin(vs[i]) * Math.sin(us[j]));
          rz.push(R * Math.cos(vs[i]));
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      title = '球面 x²+y²+z²=' + R + '²';

    } else if (name === 'ellipsoid') {
      const a = 3, b = 2, c = 1.5;
      const us = linspace(0, 2 * Math.PI, n);
      const vs = linspace(0, Math.PI, n);
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          rx.push(a * Math.sin(vs[i]) * Math.cos(us[j]));
          ry.push(b * Math.sin(vs[i]) * Math.sin(us[j]));
          rz.push(c * Math.cos(vs[i]));
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      title = '椭球面';

    } else if (name === 'cone' || name === 'elliptic-cone') {
      const a = name === 'elliptic-cone' ? 2 : 1;
      const b = 1;
      const us = linspace(0, 2 * Math.PI, n);
      const vs = linspace(-2, 2, n);
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          rx.push(a * vs[j] * Math.cos(us[i]));
          ry.push(b * vs[j] * Math.sin(us[i]));
          rz.push(vs[j]);
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      title = name === 'cone' ? '圆锥面 z²=x²+y²' : '椭圆锥面';

    } else if (name === 'cylinder-x') {
      const us = linspace(0, 2 * Math.PI, n);
      const vs = linspace(-2, 2, n);
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          rx.push(R * Math.cos(us[i]));
          ry.push(R * Math.sin(us[i]));
          rz.push(vs[j]);
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      title = '圆柱面 x²+y²=' + R + '²';

    } else if (name === 'paraboloid') {
      const xs = linspace(-2, 2, n);
      const ys = linspace(-2, 2, n);
      const grid = meshgrid(xs, ys);
      X = grid.X; Y = grid.Y; Z = [];
      for (let i = 0; i < n; i++) {
        const rz = [];
        for (let j = 0; j < n; j++) {
          rz.push(X[i][j] ** 2 + Y[i][j] ** 2);
        }
        Z.push(rz);
      }
      title = '椭圆抛物面 z=x²+y²';

    } else if (name === 'hyperboloid1') {
      const us = linspace(0, 2 * Math.PI, n);
      const vs = linspace(-2, 2, n);
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          const r = Math.sqrt(1 + vs[j] ** 2);
          rx.push(r * Math.cos(us[i]));
          ry.push(r * Math.sin(us[i]));
          rz.push(vs[j]);
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      title = '单叶双曲面 x²+y²-z²=1';

    } else if (name === 'hyperboloid2') {
      const us = linspace(0, 2 * Math.PI, n);
      // 【修复】双叶双曲面的 z 必须 >= 1，否则开根号会出现 NaN
      const vs = linspace(1, 3, n); 
      X = []; Y = []; Z = [];
      for (let i = 0; i < n; i++) {
        const rx = [], ry = [], rz = [];
        for (let j = 0; j < n; j++) {
          const r = Math.sqrt(vs[j] ** 2 - 1);
          rx.push(r * Math.cos(us[i]));
          ry.push(r * Math.sin(us[i]));
          rz.push(vs[j]);
        }
        X.push(rx); Y.push(ry); Z.push(rz);
      }
      const X2 = X.map(r => r.slice()), Y2 = Y.map(r => r.slice());
      const Z2 = Z.map(r => r.map(v => -v));
      state.traces3d.push({
        type: 'surface', x: X, y: Y, z: Z,
        name: '双叶双曲面(上)', colorscale: 'Viridis', opacity, showscale: true,
      });
      state.traces3d.push({
        type: 'surface', x: X2, y: Y2, z: Z2,
        name: '双叶双曲面(下)', colorscale: 'Viridis', opacity, showscale: false,
      });
      setStatus('已绘制双叶双曲面');
      return;

    } else if (name === 'hyperbolic-paraboloid') {
      const xs = linspace(-3, 3, n);
      const ys = linspace(-3, 3, n);
      const grid = meshgrid(xs, ys);
      X = grid.X; Y = grid.Y; Z = [];
      for (let i = 0; i < n; i++) {
        const rz = [];
        for (let j = 0; j < n; j++) {
          rz.push(X[i][j] ** 2 - Y[i][j] ** 2);
        }
        Z.push(rz);
      }
      title = '双曲抛物面 z=x²-y²';

    } else {
      showError('未知的二次曲面类型');
      return;
    }

    state.traces3d.push({
      type: 'surface',
      x: X, y: Y, z: Z,
      name: title,
      colorscale: 'Viridis',
      opacity,
      showscale: true,
    });
    setStatus('已绘制：' + title);
  }

  /** 添加旋转曲面 */
  function addRotationSurface(compiled, axis, min, max, n, opacity) {
    const xs = linspace(min, max, n);
    const thetas = linspace(0, 2 * Math.PI, n);
    const X = [], Y = [], Z = [];
    for (let i = 0; i < n; i++) {
      const rx = [], ry = [], rz = [];
      for (let j = 0; j < n; j++) {
        try {
          const r = compiled.evaluate({ x: xs[j] });
          if (!isFinite(r)) { rx.push(null); ry.push(null); rz.push(null); continue; }
          if (axis === 'x') {
            rx.push(xs[j]);
            ry.push(r * Math.cos(thetas[i]));
            rz.push(r * Math.sin(thetas[i]));
          } else {
            rx.push(r * Math.cos(thetas[i]));
            ry.push(r * Math.sin(thetas[i]));
            rz.push(xs[j]);
          }
        } catch { rx.push(null); ry.push(null); rz.push(null); }
      }
      X.push(rx); Y.push(ry); Z.push(rz);
    }
    state.traces3d.push({
      type: 'surface',
      x: X, y: Y, z: Z,
      name: '旋转曲面',
      colorscale: 'Viridis',
      opacity,
      showscale: true,
    });
  }

  /** 清空 3D */
  function clear3d() {
    state.traces3d = [];
    state.explicitSurfaces = [];
    $('analysisResult').classList.add('hidden');
    updateFuncList();
    renderPlot();
    setStatus('已清空 3D 图形');
  }

  // ========== 剖分与辅助分析 ==========

  function findExplicitSurface() {
    if (state.explicitSurfaces.length === 0) return null;
    return state.explicitSurfaces[state.explicitSurfaces.length - 1];
  }

  function partialDerivative(expr, variable) {
    try {
      const processed = preprocessExpr(expr);
      const node = math.parse(processed);
      const deriv = math.derivative(node, variable);
      return deriv.compile();
    } catch (e) {
      return null;
    }
  }

  function fmt(n) {
    if (!isFinite(n)) return String(n);
    return Number(n.toFixed(4)).toString();
  }

  function showAnalysisResult(html) {
    const box = $('analysisResult');
    box.innerHTML = html;
    box.classList.remove('hidden');
  }

  function computeTangentPlane() {
    clearError();
    const surf = findExplicitSurface();
    if (!surf) { showError('请先绘制一个显式曲面 z = f(x,y)'); return; }
    const x0 = parseFloat($('tangentX0').value);
    const y0 = parseFloat($('tangentY0').value);
    if (isNaN(x0) || isNaN(y0)) { showError('切点坐标无效'); return; }

    const expr = surf.expr;
    const compiled = surf.compiled;
    let z0;
    try {
      z0 = compiled.evaluate({ x: x0, y: y0 });
    } catch (e) { showError('切点处函数求值失败：' + (e.message || e)); return; }
    if (!isFinite(z0)) { showError('切点 (' + x0 + ',' + y0 + ') 处函数值无定义'); return; }

    const fxCompiled = partialDerivative(expr, 'x');
    const fyCompiled = partialDerivative(expr, 'y');
    if (!fxCompiled || !fyCompiled) { showError('符号求导失败，请检查表达式'); return; }

    let fx0, fy0;
    try {
      fx0 = fxCompiled.evaluate({ x: x0, y: y0 });
      fy0 = fyCompiled.evaluate({ x: x0, y: y0 });
    } catch (e) { showError('偏导数求值失败：' + (e.message || e)); return; }

    const xMin = parseFloat($('range3dXmin').value);
    const xMax = parseFloat($('range3dXmax').value);
    const yMin = parseFloat($('range3dYmin').value);
    const yMax = parseFloat($('range3dYmax').value);
    const n = 30;
    const xs = linspace(xMin, xMax, n);
    const ys = linspace(yMin, yMax, n);
    const { X, Y } = meshgrid(xs, ys);
    const Z = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) {
        row.push(z0 + fx0 * (X[i][j] - x0) + fy0 * (Y[i][j] - y0));
      }
      Z.push(row);
    }
    state.traces3d.push({
      type: 'surface',
      x: xs, y: ys, z: Z,
      name: '切平面 @(' + fmt(x0) + ',' + fmt(y0) + ')',
      colorscale: [[0, '#e74c3c'], [1, '#e74c3c']],
      opacity: 0.6,
      showscale: false,
    });
    state.traces3d.push({
      type: 'scatter3d',
      mode: 'markers',
      x: [x0], y: [y0], z: [z0],
      marker: { size: 6, color: '#c0392b', symbol: 'diamond' },
      name: '切点',
      showlegend: true,
    });

    const planeExpr = 'z = ' + fmt(z0) + ' + ' + fmt(fx0) + '(x-' + fmt(x0) + ') + ' + fmt(fy0) + '(y-' + fmt(y0) + ')';
    showAnalysisResult(
      '<div class="formula-line"><span class="label">切点：</span>(' + fmt(x0) + ', ' + fmt(y0) + ', ' + fmt(z0) + ')</div>' +
      '<div class="formula-line"><span class="label">∂f/∂x：</span>' + fmt(fx0) + '</div>' +
      '<div class="formula-line"><span class="label">∂f/∂y：</span>' + fmt(fy0) + '</div>' +
      '<div class="formula-line"><span class="label">切平面：</span>' + planeExpr + '</div>'
    );
    updateFuncList();
    renderPlot();
    setStatus('已计算切平面');
  }

  function computeNormalVector() {
    clearError();
    const surf = findExplicitSurface();
    if (!surf) { showError('请先绘制一个显式曲面 z = f(x,y)'); return; }
    const x0 = parseFloat($('tangentX0').value);
    const y0 = parseFloat($('tangentY0').value);
    if (isNaN(x0) || isNaN(y0)) { showError('切点坐标无效'); return; }

    const expr = surf.expr;
    const compiled = surf.compiled;
    let z0;
    try { z0 = compiled.evaluate({ x: x0, y: y0 }); } catch (e) { showError('切点处函数求值失败'); return; }
    if (!isFinite(z0)) { showError('切点处函数值无定义'); return; }

    const fxCompiled = partialDerivative(expr, 'x');
    const fyCompiled = partialDerivative(expr, 'y');
    if (!fxCompiled || !fyCompiled) { showError('符号求导失败'); return; }
    let fx0, fy0;
    try {
      fx0 = fxCompiled.evaluate({ x: x0, y: y0 });
      fy0 = fyCompiled.evaluate({ x: x0, y: y0 });
    } catch (e) { showError('偏导数求值失败'); return; }

    const len = Math.sqrt(fx0 * fx0 + fy0 * fy0 + 1);
    const nx = fx0 / len, ny = fy0 / len, nz = -1 / len;
    const scale = 1.5;
    state.traces3d.push({
      type: 'scatter3d',
      mode: 'lines',
      x: [x0, x0 + nx * scale],
      y: [y0, y0 + ny * scale],
      z: [z0, z0 + nz * scale],
      line: { color: '#27ae60', width: 6 },
      name: '法向量 @(' + fmt(x0) + ',' + fmt(y0) + ')',
    });
    state.traces3d.push({
      type: 'scatter3d',
      mode: 'markers',
      x: [x0 + nx * scale],
      y: [y0 + ny * scale],
      z: [z0 + nz * scale],
      marker: { size: 4, color: '#27ae60', symbol: 'circle' },
      name: '法向量端点',
      showlegend: false,
    });

    showAnalysisResult(
      '<div class="formula-line"><span class="label">法向量 n = (fx, fy, -1)：</span></div>' +
      '<div class="formula-line">原始：(' + fmt(fx0) + ', ' + fmt(fy0) + ', -1)</div>' +
      '<div class="formula-line">单位化：(' + fmt(nx) + ', ' + fmt(ny) + ', ' + fmt(nz) + ')</div>'
    );
    updateFuncList();
    renderPlot();
    setStatus('已计算法向量');
  }

  function showContourPlot() {
    clearError();
    const surf = findExplicitSurface();
    if (!surf) { showError('请先绘制一个显式曲面'); return; }
    const xs = surf.xs, ys = surf.ys, Z = surf.Z;
    const flatZ = Z.map(row => row.map(() => 0));
    const trace = {
      type: 'surface',
      x: xs,
      y: ys,
      z: flatZ,
      surfacecolor: Z,
      name: '等高线图',
      colorscale: 'Viridis',
      showscale: true,
      contours: {
        z: { show: true, usecolormap: true, highlightcolor: '#fff', width: 1 }
      },
      opacity: 0.9,
    };
    state.traces3d.push(trace);
    updateFuncList();
    renderPlot();
    setStatus('已绘制等高线图（投影至 XY 平面）');
  }

  function showCrossSection() {
    clearError();
    const surf = findExplicitSurface();
    if (!surf) { showError('请先绘制一个显式曲面'); return; }
    const plane = $('crossSectionPlane').value;
    const val = parseFloat($('crossSectionValue').value);
    if (isNaN(val)) { showError('截面值无效'); return; }

    const xs = surf.xs, ys = surf.ys, Z = surf.Z;
    let trace;
    if (plane === 'z') {
      const flatZ = Z.map(row => row.map(() => val));
      trace = {
        type: 'surface',
        x: xs, y: ys, z: flatZ,
        name: '截面 z=' + fmt(val),
        colorscale: [[0, 'rgba(230,126,34,0.3)'], [1, 'rgba(230,126,34,0.3)']],
        showscale: false,
        opacity: 0.4,
        surfacecolor: Z,
        contours: {
          z: { show: true, start: val, end: val, size: 0.01, color: '#e67e22', width: 4 }
        },
      };
    } else if (plane === 'x') {
      const idx = xs.findIndex(v => v >= val);
      const colIdx = idx >= 0 ? idx : xs.length - 1;
      const yVals = ys, zVals = Z.map(r => r[colIdx]);
      trace = {
        type: 'scatter3d',
        mode: 'lines',
        x: new Array(yVals.length).fill(val),
        y: yVals,
        z: zVals,
        line: { color: '#e67e22', width: 5 },
        name: '截面 x=' + fmt(val),
      };
    } else {
      const idx = ys.findIndex(v => v >= val);
      const rowIdx = idx >= 0 ? idx : ys.length - 1;
      const xVals = xs, zVals = Z[rowIdx];
      trace = {
        type: 'scatter3d',
        mode: 'lines',
        x: xVals,
        y: new Array(xVals.length).fill(val),
        z: zVals,
        line: { color: '#e67e22', width: 5 },
        name: '截面 y=' + fmt(val),
      };
    }
    state.traces3d.push(trace);
    updateFuncList();
    renderPlot();
    setStatus('已绘制截面视图');
  }

  function showProjection(plane) {
    clearError();
    const surf = findExplicitSurface();
    if (!surf) { showError('请先绘制一个显式曲面'); return; }
    const xs = surf.xs, ys = surf.ys, Z = surf.Z;
    let trace;
    if (plane === 'XY') {
      const flatZ = Z.map(row => row.map(() => 0));
      trace = {
        type: 'surface',
        x: xs, y: ys, z: flatZ,
        surfacecolor: Z,
        name: 'XY 投影',
        colorscale: 'Viridis',
        showscale: true,
        opacity: 0.85,
        contours: { z: { show: true, usecolormap: true, width: 1 } },
      };
    } else if (plane === 'XZ') {
      const px = [], pz = [];
      for (let i = 0; i < Z.length; i++) {
        for (let j = 0; j < Z[i].length; j++) {
          if (Z[i][j] != null) { px.push(xs[j]); pz.push(Z[i][j]); }
        }
      }
      trace = {
        type: 'scatter3d',
        mode: 'markers',
        x: px,
        y: new Array(px.length).fill(0),
        z: pz,
        marker: { size: 2, color: '#3498db', opacity: 0.5 },
        name: 'XZ 投影',
      };
    } else {
      const py = [], pz = [];
      for (let i = 0; i < Z.length; i++) {
        for (let j = 0; j < Z[i].length; j++) {
          if (Z[i][j] != null) { py.push(ys[i]); pz.push(Z[i][j]); }
        }
      }
      trace = {
        type: 'scatter3d',
        mode: 'markers',
        x: new Array(py.length).fill(0),
        y: py,
        z: pz,
        marker: { size: 2, color: '#9b59b6', opacity: 0.5 },
        name: 'YZ 投影',
      };
    }
    state.traces3d.push(trace);
    updateFuncList();
    renderPlot();
    setStatus('已绘制 ' + plane + ' 投影');
  }

  // ========== 渲染 ==========

  function getLayout() {
    const showGrid = $('showGrid').checked;
    const showAxes = $('showAxes').checked;

    if (state.mode === '2d') {
      return {
        margin: { l: 50, r: 20, t: 30, b: 50 },
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: '#fff',
        xaxis: {
          title: 'x',
          showgrid: showGrid,
          zeroline: showAxes,
          showline: showAxes,
          gridcolor: '#eee',
          zerolinecolor: '#999',
        },
        yaxis: {
          title: 'y',
          showgrid: showGrid,
          zeroline: showAxes,
          showline: showAxes,
          gridcolor: '#eee',
          zerolinecolor: '#999',
          scaleanchor: 'x',
          scaleratio: 1,
        },
        hovermode: 'closest',
        showlegend: true,
        legend: { orientation: 'h', y: -0.15 },
      };
    } else {
      const viewPreset = $('viewPreset').value;
      let eye;
      switch (viewPreset) {
        case 'top': eye = { x: 0, y: 0, z: 2.5 }; break;
        case 'front': eye = { x: 0, y: 2.5, z: 0 }; break;
        case 'side': eye = { x: 2.5, y: 0, z: 0 }; break;
        case 'iso': eye = { x: 1.5, y: 1.5, z: 1.5 }; break;
        default: eye = { x: 1.5, y: -1.5, z: 1.2 };
      }
      return {
        margin: { l: 0, r: 0, t: 30, b: 0 },
        paper_bgcolor: 'rgba(0,0,0,0)',
        scene: {
          xaxis: { title: 'x', showgrid: showGrid, zeroline: showAxes, showline: showAxes, gridcolor: '#eee' },
          yaxis: { title: 'y', showgrid: showGrid, zeroline: showAxes, showline: showAxes, gridcolor: '#eee' },
          zaxis: { title: 'z', showgrid: showGrid, zeroline: showAxes, showline: showAxes, gridcolor: '#eee' },
          camera: { eye },
          // 【修复】改为 data，防止 3D 图形比例被强行拉伸
          aspectmode: 'data',
        },
        showlegend: true,
        legend: { orientation: 'h', y: 0 },
      };
    }
  }

  function renderPlot() {
    const traces = state.mode === '2d' ? state.traces2d : state.traces3d;
    const layout = getLayout();
    const config = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d', 'toggleSpikelines', 'hoverCompareCartesian'],
      toImageButtonOptions: { format: 'png', scale: 2 },
    };

    Plotly.react(plotContainer, traces, layout, config);
  }

  // ========== 函数列表 ==========

  function updateFuncList() {
    const list = $('funcList');
    const traces = state.mode === '2d' ? state.traces2d : state.traces3d;
    if (traces.length === 0) {
      list.innerHTML = '<p class="empty-hint">暂无函数</p>';
      return;
    }
    list.innerHTML = traces.map((t, i) =>
      `<div class="func-item">
        <span class="func-expr">${t.name || ('轨迹 ' + (i + 1))}</span>
        <button class="func-remove" data-idx="${i}">删除</button>
      </div>`
    ).join('');
  }

  function removeTrace(idx) {
    const traces = state.mode === '2d' ? state.traces2d : state.traces3d;
    traces.splice(idx, 1);
    if (state.mode === '3d') {
      state.explicitSurfaces = [];
    }
    updateFuncList();
    renderPlot();
    setStatus('已删除一个轨迹');
  }

  // ========== 预设库 ==========

  function applyPreset(btn) {
    const type = btn.dataset.type;
    if (type === 'polar') {
      switchMode('2d');
      $('exprType2d').value = 'polar';
      onExprType2dChange();
      $('exprR').value = btn.dataset.expr;
      addFunction2d();
    } else if (type === '3d') {
      switchMode('3d');
      if (btn.dataset.quadric) {
        $('surfType3d').value = 'quadric';
        onSurfTypeChange();
        $('quadricSelect').value = btn.dataset.quadric;
        addSurface3d();
      } else {
        $('surfType3d').value = 'explicit';
        onSurfTypeChange();
        $('exprZ').value = btn.dataset.expr;
        addSurface3d();
      }
    } else {
      switchMode('2d');
      $('exprType2d').value = 'explicit';
      onExprType2dChange();
      $('exprY').value = btn.dataset.expr;
      addFunction2d();
    }
  }

  // ========== 配置保存/载入 ==========

  function saveConfig() {
    const config = {
      mode: state.mode,
      traces2d: state.traces2d.map(t => ({ name: t.name })),
      traces3d: state.traces3d.map(t => ({ name: t.name })),
      params: {
        lineColor: $('lineColor').value,
        lineWidth: $('lineWidth').value,
        opacity: $('opacity').value,
        showGrid: $('showGrid').checked,
        showAxes: $('showAxes').checked,
        viewPreset: $('viewPreset').value,
      },
      inputs: {
        exprType2d: $('exprType2d').value,
        exprY: $('exprY').value,
        exprR: $('exprR').value,
        exprXt: $('exprXt').value,
        exprYt: $('exprYt').value,
        exprImplicit: $('exprImplicit').value,
        range2dMin: $('range2dMin').value,
        range2dMax: $('range2dMax').value,
        fillIntegral: $('fillIntegral').checked,
        showAnnotation: $('showAnnotation').checked,
        coordSystem: $('coordSystem').value,
        surfType3d: $('surfType3d').value,
        exprZ: $('exprZ').value,
        range3dXmin: $('range3dXmin').value,
        range3dXmax: $('range3dXmax').value,
        range3dYmin: $('range3dYmin').value,
        range3dYmax: $('range3dYmax').value,
        gridDensity: $('gridDensity').value,
        tangentX0: $('tangentX0').value,
        tangentY0: $('tangentY0').value,
        crossSectionPlane: $('crossSectionPlane').value,
        crossSectionValue: $('crossSectionValue').value,
      },
    };
    try {
      localStorage.setItem('mathVisConfig', JSON.stringify(config));
      setStatus('配置已保存到本地');
    } catch (e) {
      showError('保存失败：' + (e.message || e));
    }
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem('mathVisConfig');
      if (!raw) { setStatus('没有已保存的配置'); return; }
      const c = JSON.parse(raw);
      if (c.params) {
        $('lineColor').value = c.params.lineColor;
        $('lineWidth').value = c.params.lineWidth;
        $('lineWidthVal').textContent = c.params.lineWidth;
        $('opacity').value = c.params.opacity;
        $('opacityVal').textContent = c.params.opacity;
        $('showGrid').checked = c.params.showGrid;
        $('showAxes').checked = c.params.showAxes;
        $('viewPreset').value = c.params.viewPreset;
      }
      if (c.inputs) {
        Object.keys(c.inputs).forEach(k => {
          if (!$(k)) return;
          if (k === 'fillIntegral' || k === 'showAnnotation') {
            $(k).checked = c.inputs[k];
          } else {
            $(k).value = c.inputs[k];
          }
        });
        onExprType2dChange();
        onSurfTypeChange();
      }
      if (c.mode) switchMode(c.mode);
      setStatus('配置已载入');
    } catch (e) {
      showError('载入失败：' + (e.message || e));
    }
  }

  // ========== 导出 ==========

  // 【修复】透明背景 PNG 导出逻辑
  async function exportPng(transparent) {
    if (!transparent) {
      Plotly.downloadImage(plotContainer, {
        format: 'png', width: 1200, height: 800, scale: 2,
        filename: 'math_visualization_' + Date.now() + '.png',
      });
      setStatus('已导出 PNG');
      return;
    }

    const oldPaper = plotContainer._fullLayout.paper_bgcolor;
    const oldPlot = plotContainer._fullLayout.plot_bgcolor;

    try {
      // 临时将背景设为透明
      await Plotly.relayout(plotContainer, {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)'
      });
      
      const dataUrl = await Plotly.toImage(plotContainer, {
        format: 'png', width: 1200, height: 800, scale: 2,
      });
      
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'math_visualization_transparent_' + Date.now() + '.png';
      a.click();
      setStatus('已导出透明背景 PNG');
    } catch (e) {
      showError('导出透明背景失败：' + (e.message || e));
    } finally {
      // 恢复原本的背景色
      await Plotly.relayout(plotContainer, {
        paper_bgcolor: oldPaper,
        plot_bgcolor: oldPlot
      });
    }
  }

  /** 导出 GIF（旋转动画） */
  function exportGif() {
    if (state.mode !== '3d') {
      showError('GIF 导出仅支持 3D 模式');
      return;
    }
    setStatus('正在生成 GIF，请稍候...');

    const gif = new GIF({
      workers: 2,
      quality: 10,
      width: 800,
      height: 600,
      workerScript: 'lib/gif.worker.js', 
    });

    const frames = 24;
    let captured = 0;

    // 【修复】安全获取相机视角，防止报错
    const fullLayout = plotContainer._fullLayout;
    const origEye = (fullLayout.scene && fullLayout.scene.camera && fullLayout.scene.camera.eye) 
      ? fullLayout.scene.camera.eye 
      : { x: 1.5, y: -1.5, z: 1.2 };
      
    const radius = Math.sqrt(origEye.x ** 2 + origEye.y ** 2 + origEye.z ** 2);
    const startAngle = Math.atan2(origEye.y, origEye.x);

    function captureFrame(i) {
      const angle = startAngle + (i / frames) * 2 * Math.PI;
      const eye = {
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle),
        z: origEye.z,
      };
      Plotly.relayout(plotContainer, { 'scene.camera.eye': eye }).then(() => {
        return Plotly.toImage(plotContainer, { format: 'png', width: 800, height: 600 });
      }).then((dataUrl) => {
        const img = new Image();
        img.onload = () => {
          gif.addFrame(img, { delay: 80, copy: true });
          captured++;
          if (captured < frames) {
            captureFrame(captured);
          } else {
            Plotly.relayout(plotContainer, { 'scene.camera.eye': origEye });
            gif.on('finished', (blob) => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'math_rotation_' + Date.now() + '.gif';
              a.click();
              setStatus('GIF 导出完成');
            });
            gif.render();
          }
        };
        img.src = dataUrl;
      }).catch((e) => {
        showError('GIF 生成失败：' + (e.message || e));
      });
    }

    captureFrame(0);
  }

  // ========== 事件绑定 ==========
  function bindEvents() {
    $('mode2d').addEventListener('click', () => switchMode('2d'));
    $('mode3d').addEventListener('click', () => switchMode('3d'));

    $('exprType2d').addEventListener('change', onExprType2dChange);
    $('surfType3d').addEventListener('change', onSurfTypeChange);

    $('btnAdd2d').addEventListener('click', addFunction2d);
    $('btnClear2d').addEventListener('click', clear2d);
    $('btnAdd3d').addEventListener('click', addSurface3d);
    $('btnClear3d').addEventListener('click', clear3d);

    $('lineWidth').addEventListener('input', (e) => { $('lineWidthVal').textContent = e.target.value; });
    $('opacity').addEventListener('input', (e) => { $('opacityVal').textContent = e.target.value; });
    $('viewPreset').addEventListener('change', renderPlot);
    $('showGrid').addEventListener('change', renderPlot);
    $('showAxes').addEventListener('change', renderPlot);

    $('btnSaveConfig').addEventListener('click', saveConfig);
    $('btnLoadConfig').addEventListener('click', loadConfig);

    $('btnExportPng').addEventListener('click', () => exportPng(false));
    $('btnExportPngTrans').addEventListener('click', () => exportPng(true));
    $('btnExportGif').addEventListener('click', exportGif);

    $('btnTangentPlane').addEventListener('click', computeTangentPlane);
    $('btnNormalVector').addEventListener('click', computeNormalVector);
    $('btnContour').addEventListener('click', showContourPlot);
    $('btnCrossSection').addEventListener('click', showCrossSection);
    $('btnProjectionXY').addEventListener('click', () => showProjection('XY'));
    $('btnProjectionXZ').addEventListener('click', () => showProjection('XZ'));
    $('btnProjectionYZ').addEventListener('click', () => showProjection('YZ'));

    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.addEventListener('click', () => applyPreset(btn));
    });

    $('funcList').addEventListener('click', (e) => {
      if (e.target.classList.contains('func-remove')) {
        removeTrace(parseInt(e.target.dataset.idx, 10));
      }
    });

    $('exprY').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFunction2d(); });
    $('exprR').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFunction2d(); });
    $('exprXt').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFunction2d(); });
    $('exprYt').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFunction2d(); });
    $('exprImplicit').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFunction2d(); });
    $('exprZ').addEventListener('keydown', (e) => { if (e.key === 'Enter') addSurface3d(); });

    window.addEventListener('resize', () => {
      Plotly.Plots.resize(plotContainer);
    });

    // ==========================================
    // 【新增】侧边栏折叠面板交互逻辑
    // ==========================================
    const panels = document.querySelectorAll('.panel');
    panels.forEach(panel => {
      const title = panel.querySelector('.panel-title');
      if (!title) return;

      title.addEventListener('click', () => {
        const isExpanded = panel.classList.toggle('expanded');
        const icon = title.querySelector('.toggle-icon');
        if (icon) {
          icon.textContent = isExpanded ? '▼' : '▶';
        }
        
        // 通知图表自适应大小
        if (window.Plotly) {
          setTimeout(() => {
            const plotContainer = document.getElementById('plotContainer');
            if (plotContainer) {
              Plotly.Plots.resize(plotContainer);
            }
          }, 300); 
        }
      });
    });
    // ==========================================
  }

  // ========== 初始化 ==========
  function init() {
    bindEvents();
    switchMode('2d');
    setStatus('系统就绪，请输入函数表达式开始绘图');
  }

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();