/* =========================================================
   SUPABASE CONFIG
========================================================= */

const SUPABASE_URL =
    "https://brefhqvaflxqxnovqsft.supabase.co";

const SUPABASE_PUBLISHABLE_KEY =
    "sb_publishable_ZhNgutN13tFVZOlIcwWsLw_znhwDLP8";


const supabaseClient =
    window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        }
    );


/* =========================================================
   STATE
========================================================= */

const state = {

    user: null,

    profile: null,

    tasks: [],

    history: []

};


/* =========================================================
   DOM
========================================================= */

const $ =
    selector =>
        document.querySelector(selector);


const authScreen =
    $("#auth-screen");

const mainScreen =
    $("#main-screen");

const authMessage =
    $("#auth-message");

const taskModal =
    $("#task-modal");

const growthModal =
    $("#growth-modal");

const svgTrunk =
    $("#svg-trunk");

const svgBranches =
    $("#svg-branches");

const svgLeaves =
    $("#svg-leaves");

const svgFlowers =
    $("#svg-flowers");


/* =========================================================
   SVG NAMESPACE
========================================================= */

const SVG_NS =
    "http://www.w3.org/2000/svg";


/* =========================================================
   INIT
========================================================= */

document.addEventListener(
    "DOMContentLoaded",
    init
);


async function init() {

    setToday();

    bindEvents();


    const {
        data,
        error
    } =
        await supabaseClient
            .auth
            .getSession();


    if (error) {

        console.error(error);

        showAuth();

        return;
    }


    if (data.session) {

        state.user =
            data.session.user;

        await loadApplication();

    } else {

        showAuth();

    }


    supabaseClient
        .auth
        .onAuthStateChange(
            async (_event, session) => {

                if (session) {

                    state.user =
                        session.user;

                    await loadApplication();

                } else {

                    state.user = null;

                    state.profile = null;

                    state.tasks = [];

                    state.history = [];

                    showAuth();

                }

            }
        );

}


/* =========================================================
   EVENTS
========================================================= */

function bindEvents() {

    $("#login-button")
        .addEventListener(
            "click",
            login
        );


    $("#signup-button")
        .addEventListener(
            "click",
            signup
        );


    $("#logout-button")
        .addEventListener(
            "click",
            logout
        );


    $("#add-task-button")
        .addEventListener(
            "click",
            openTaskModal
        );


    $("#close-modal-button")
        .addEventListener(
            "click",
            closeTaskModal
        );


    $("#create-task-button")
        .addEventListener(
            "click",
            createTask
        );


    $("#close-growth-button")
        .addEventListener(
            "click",
            closeGrowthModal
        );


    taskModal.addEventListener(
        "click",
        event => {

            if (
                event.target ===
                taskModal
            ) {

                closeTaskModal();

            }

        }
    );


    growthModal.addEventListener(
        "click",
        event => {

            if (
                event.target ===
                growthModal
            ) {

                closeGrowthModal();

            }

        }
    );


    $("#task-title")
        .addEventListener(
            "keydown",
            event => {

                if (
                    event.key === "Enter"
                ) {

                    createTask();

                }

            }
        );

}


/* =========================================================
   AUTH
========================================================= */

async function login() {

    const email =
        $("#email").value.trim();

    const password =
        $("#password").value;


    if (!email || !password) {

        authMessage.textContent =
            "メールアドレスとパスワードを入力してください。";

        return;
    }


    setAuthLoading(true);


    const {
        error
    } =
        await supabaseClient
            .auth
            .signInWithPassword({
                email,
                password
            });


    setAuthLoading(false);


    if (error) {

        authMessage.textContent =
            error.message;

        return;
    }


    authMessage.textContent = "";

}


async function signup() {

    const email =
        $("#email").value.trim();

    const password =
        $("#password").value;


    if (!email || !password) {

        authMessage.textContent =
            "メールアドレスとパスワードを入力してください。";

        return;
    }


    if (password.length < 6) {

        authMessage.textContent =
            "パスワードは6文字以上にしてください。";

        return;
    }


    setAuthLoading(true);


    const {
        data,
        error
    } =
        await supabaseClient
            .auth
            .signUp({
                email,
                password
            });


    setAuthLoading(false);


    if (error) {

        authMessage.textContent =
            error.message;

        return;
    }


    if (!data.session) {

        authMessage.textContent =
            "確認メールを確認してください。";

    }

}


async function logout() {

    await supabaseClient
        .auth
        .signOut();

}


function setAuthLoading(
    loading
) {

    $("#login-button").disabled =
        loading;

    $("#signup-button").disabled =
        loading;

}


/* =========================================================
   APPLICATION LOAD
========================================================= */

async function loadApplication() {

    showMain();


    await ensureProfile();


    await Promise.all([

        loadProfile(),

        loadTasks(),

        loadHistory()

    ]);


    renderAll();

}


/* =========================================================
   PROFILE
========================================================= */

async function ensureProfile() {

    const {
        data,
        error
    } =
        await supabaseClient
            .from("profiles")
            .select("id")
            .eq(
                "id",
                state.user.id
            )
            .maybeSingle();


    if (error) {

        console.error(error);

        return;
    }


    if (!data) {

        const {
            error: insertError
        } =
            await supabaseClient
                .from("profiles")
                .insert({
                    id: state.user.id
                });


        if (insertError) {

            console.error(
                insertError
            );

        }

    }

}


async function loadProfile() {

    const {
        data,
        error
    } =
        await supabaseClient
            .from("profiles")
            .select("*")
            .eq(
                "id",
                state.user.id
            )
            .single();


    if (error) {

        console.error(error);

        return;
    }


    state.profile =
        data;

}


/* =========================================================
   TASKS
========================================================= */

async function loadTasks() {

    const today =
        getLocalDateString();


    const {
        data,
        error
    } =
        await supabaseClient
            .from("tasks")
            .select("*")
            .eq(
                "user_id",
                state.user.id
            )
            .eq(
                "task_date",
                today
            )
            .order(
                "completed",
                {
                    ascending: true
                }
            )
            .order(
                "created_at",
                {
                    ascending: true
                }
            );


    if (error) {

        console.error(error);

        return;
    }


    state.tasks =
        data || [];

}


async function createTask() {

    const subject =
        $("#task-subject").value;

    const title =
        $("#task-title")
            .value
            .trim();

    const difficulty =
        $("#task-difficulty").value;


    if (!title) {

        $("#task-message")
            .textContent =
            "勉強内容を入力してください。";

        return;
    }


    const growthMap = {

        light: 1,

        normal: 2,

        heavy: 3

    };


    const {
        error
    } =
        await supabaseClient
            .from("tasks")
            .insert({

                user_id:
                    state.user.id,

                title,

                subject,

                difficulty,

                growth_points:
                    growthMap[difficulty],

                task_date:
                    getLocalDateString()

            });


    if (error) {

        console.error(error);

        $("#task-message")
            .textContent =
            "タスクを追加できませんでした。";

        return;
    }


    $("#task-title").value =
        "";

    $("#task-message")
        .textContent =
        "";


    closeTaskModal();


    await loadTasks();

    renderTasks();

}


/* =========================================================
   COMPLETE TASK
========================================================= */

async function completeTask(
    taskId
) {

    const task =
        state.tasks.find(
            item =>
                item.id === taskId
        );


    if (!task || task.completed) {
        return;
    }


    /*
     * Supabase側のRPCで
     *
     * 1. タスク完了
     * 2. 成長イベント記録
     * 3. 盆栽更新
     *
     * を一つの処理として行う。
     */

    const {
        data,
        error
    } =
        await supabaseClient
            .rpc(
                "complete_task",
                {
                    target_task_id:
                        taskId
                }
            );


    if (error) {

        console.error(error);

        alert(
            "タスクを完了できませんでした。\n" +
            error.message
        );

        return;
    }


    if (!data) {
        return;
    }


    /*
     * まず画面上のタスクを完了状態にする
     */

    task.completed =
        true;

    task.completed_at =
        new Date().toISOString();


    /*
     * 成長演出
     */

    playGrowthAnimation(
        data.growth_type
    );


    /*
     * データを再取得
     */

    await Promise.all([

        loadProfile(),

        loadTasks(),

        loadHistory()

    ]);


    renderAll();


    /*
     * 演出モーダル
     */

    if (!data.already_completed) {

        showGrowthResult(
            task,
            data
        );

    }

}


/* =========================================================
   HISTORY
========================================================= */

async function loadHistory() {

    const {
        data,
        error
    } =
        await supabaseClient
            .from("growth_events")
            .select(`
                id,
                growth_points,
                growth_type,
                created_at,
                tasks (
                    title,
                    subject
                )
            `)
            .eq(
                "user_id",
                state.user.id
            )
            .order(
                "created_at",
                {
                    ascending: false
                }
            )
            .limit(20);


    if (error) {

        console.error(error);

        return;
    }


    state.history =
        data || [];

}


/* =========================================================
   RENDER
========================================================= */

function renderAll() {

    renderProfile();

    renderTasks();

    renderHistory();

    renderBonsai();

}


function renderProfile() {

    if (!state.profile) {
        return;
    }


    const growth =
        Number(
            state.profile.bonsai_growth || 0
        );


    $("#growth-value")
        .textContent =
        growth;


    /*
     * 100ごとに1段階。
     */

    const current =
        growth % 100;

    const remaining =
        current === 0
            ? 100
            : 100 - current;


    $("#next-growth-value")
        .textContent =
        remaining;


    $("#growth-bar-fill")
        .style.width =
            `${current}%`;

}


function renderTasks() {

    const container =
        $("#task-list");


    container.innerHTML =
        "";


    if (
        state.tasks.length === 0
    ) {

        container.innerHTML = `
            <div class="empty-state">
                今日のタスクはまだありません。<br>
                ＋ボタンから勉強内容を追加してください。
            </div>
        `;

        $("#task-summary")
            .textContent =
            "0 / 0 完了";

        return;
    }


    const completed =
        state.tasks.filter(
            task =>
                task.completed
        ).length;


    $("#task-summary")
        .textContent =
        `${completed} / ${state.tasks.length} 完了`;


    for (
        const task of state.tasks
    ) {

        const element =
            document.createElement(
                "div"
            );


        element.className =
            "task" +
            (
                task.completed
                    ? " completed"
                    : ""
            );


        element.innerHTML = `

            <button
                class="task-checkbox"
                aria-label="タスク完了"
                ${
                    task.completed
                        ? "disabled"
                        : ""
                }
            ></button>

            <div class="task-main">

                <div class="task-title">
                    ${escapeHtml(
                        task.title
                    )}
                </div>

                <div class="task-meta">
                    ${escapeHtml(
                        task.subject
                    )}
                    ・
                    ${difficultyLabel(
                        task.difficulty
                    )}
                </div>

            </div>

            <div class="task-growth">
                +${task.growth_points}
            </div>

        `;


        if (!task.completed) {

            element
                .querySelector(
                    ".task-checkbox"
                )
                .addEventListener(
                    "click",
                    () =>
                        completeTask(
                            task.id
                        )
                );

        }


        container.appendChild(
            element
        );

    }

}


function renderHistory() {

    const container =
        $("#history-list");


    container.innerHTML =
        "";


    if (
        state.history.length === 0
    ) {

        container.innerHTML = `
            <div class="empty-state">
                タスクを完了すると、
                ここに成長記録が表示されます。
            </div>
        `;

        return;
    }


    for (
        const event of state.history
    ) {

        const element =
            document.createElement(
                "div"
            );


        element.className =
            "history-item";


        const task =
            event.tasks;


        element.innerHTML = `

            <div>

                <div class="history-title">
                    ${escapeHtml(
                        task?.title ||
                        "タスク"
                    )}
                </div>

                <div class="history-date">
                    ${escapeHtml(
                        task?.subject ||
                        ""
                    )}
                    ・
                    ${formatDateTime(
                        event.created_at
                    )}
                </div>

            </div>

            <div class="history-growth">
                +${event.growth_points}
            </div>

        `;


        container.appendChild(
            element
        );

    }

}


/* =========================================================
   BONSAI
========================================================= */

function renderBonsai() {

    if (!state.profile) {
        return;
    }


    const growth =
        Number(
            state.profile.bonsai_growth || 0
        );


    const leaves =
        Number(
            state.profile.leaves || 0
        );


    const branches =
        Number(
            state.profile.branches || 0
        );


    const trunk =
        Number(
            state.profile.trunk || 1
        );


    const flowers =
        Number(
            state.profile.flowers || 0
        );


    renderTrunk(
        trunk,
        growth
    );


    renderBranches(
        branches,
        growth
    );


    renderLeaves(
        leaves,
        growth
    );


    renderFlowers(
        flowers,
        growth
    );

}


/* =========================================================
   TRUNK
========================================================= */

function renderTrunk(
    trunkLevel,
    growth
) {

    svgTrunk.innerHTML =
        "";


    /*
     * 幹の太さ
     */

    const width =
        Math.min(
            58,
            20 +
            trunkLevel * 2.5
        );


    /*
     * 木の高さ
     */

    const height =
        Math.min(
            250,
            155 +
            growth * 0.45
        );


    const bottom =
        395;


    const top =
        bottom - height;


    const leftX =
        300 - width / 2;


    const rightX =
        300 + width / 2;


    /*
     * 幹本体
     *
     * 少し左右に揺らして
     * 自然な樹形にする。
     */

    const trunkPath = `
        M ${leftX} ${bottom}

        C
            ${leftX - 8} ${bottom - 55},
            ${leftX + 7} ${top + 95},
            ${leftX + 5} ${top + 50}

        C
            ${leftX + 4} ${top + 20},
            ${rightX - 4} ${top + 15},
            ${rightX - 5} ${top + 48}

        C
            ${rightX - 7} ${top + 105},
            ${rightX + 7} ${bottom - 55},
            ${rightX} ${bottom}

        Z
    `;


    const trunkElement =
        createSvgElement(
            "path"
        );


    trunkElement.setAttribute(
        "d",
        trunkPath
    );


    trunkElement.setAttribute(
        "class",
        "trunk-main"
    );


    svgTrunk.appendChild(
        trunkElement
    );


    /*
     * 幹のハイライト
     */

    const highlight =
        createSvgElement(
            "path"
        );


    highlight.setAttribute(
        "d",
        `
            M ${300 - width * 0.12}
              ${bottom - 10}

            C
              ${290}
              ${bottom - 70},

              ${296}
              ${top + 80},

              ${300 - width * 0.05}
              ${top + 25}
        `
    );


    highlight.setAttribute(
        "class",
        "trunk-highlight"
    );


    svgTrunk.appendChild(
        highlight
    );

}


/* =========================================================
   BRANCHES
========================================================= */

function renderBranches(
    branchCount,
    growth
) {

    svgBranches.innerHTML =
        "";

    // position branches closer to the trunk by translating the whole group
    // keep branches using their base coordinates (avoid group translate)
    // previous attempts to translate the group caused unexpected offsets
    // so we remove the transform and rely on base path coordinates.
    if (svgBranches.hasAttribute("transform")) {
        svgBranches.removeAttribute("transform");
    }


    /*
     * 基本となる枝。
     *
     * branchCount が増えるほど
     * 外側へ枝が増える。
     */

    const baseBranches = [

        {
            d: `
                M300 245
                C270 225 238 205 200 185
            `,
            width: 11
        },

        {
            d: `
                M300 220
                C330 198 364 178 405 160
            `,
            width: 10
        },

        {
            d: `
                M296 285
                C262 267 227 255 185 245
            `,
            width: 9
        },

        {
            d: `
                M304 275
                C340 250 375 235 425 228
            `,
            width: 9
        },

        {
            d: `
                M292 195
                C270 175 250 155 235 132
            `,
            width: 7
        },

        {
            d: `
                M307 190
                C335 168 352 146 370 120
            `,
            width: 7
        }

    ];


    const visible =
        Math.min(
            baseBranches.length,
            Math.max(
                2,
                2 +
                Math.floor(
                    branchCount / 2
                )
            )
        );


    for (
        let i = 0;
        i < visible;
        i++
    ) {

        const branch =
            createSvgElement(
                "path"
            );

        // align each branch vertically with the trunk top
        const bottom = 395;

        const height =
            Math.min(
                250,
                155 +
                growth * 0.45
            );

        const top = bottom - height;

        // shift so branch roots align with trunk upper area (top + 50)
        const deltaY = (top + 50) - 245;

        branch.setAttribute(
            "d",
            baseBranches[i].d
        );

        if (deltaY !== 0) {
            branch.setAttribute("transform", `translate(0 ${deltaY})`);
        }


        branch.setAttribute(
            "class",
            "branch"
        );


        branch.style.strokeWidth =
            baseBranches[i].width;


        branch.style.opacity =
            "1";


        svgBranches.appendChild(
            branch
        );


        /*
         * 枝先の細い枝
         */

        // only add fine twigs when there are at least 4 branches
        if (
            branchCount >= 4 &&
            i < 4
        ) {

            const twig =
                createSvgElement(
                    "path"
                );


            twig.setAttribute(
                "class",
                "branch"
            );


            twig.style.strokeWidth =
                4;


            // derive twig start from the branch path end so twigs attach to branch tips
            try {
                const baseD = baseBranches[i].d;
                const nums = (baseD.match(/-?\d+\.?\d*/g) || []).map(Number);
                const endX = nums[nums.length - 2] || (205 + i * 7);
                const endY = nums[nums.length - 1] || (185 + i * 12);

                // direction vector from trunk center to branch end
                const vx = endX - 300;
                const vy = endY - (top + 25);
                const vlen = Math.max(1, Math.sqrt(vx * vx + vy * vy));
                const nx = vx / vlen;
                const ny = vy / vlen;

                // tip point slightly outward from the branch end
                const tipDist = 22;
                const tipX = endX + nx * tipDist;
                const tipY = endY + ny * tipDist;

                // control points placed along the direction vector (small perp offset)
                const cp1X = endX + nx * 8 + ny * 1;
                const cp1Y = endY + ny * 8 - nx * 1;
                const cp2X = endX + nx * 16 + ny * 2;
                const cp2Y = endY + ny * 16 - nx * 2;

                twig.setAttribute(
                    "d",
                    `M ${endX} ${endY} C ${cp1X} ${cp1Y}, ${cp2X} ${cp2Y}, ${tipX} ${tipY}`
                );

            } catch (e) {
                // fallback to previous simple coordinates if parsing fails
                twig.setAttribute(
                    "d",
                    `M ${205 + i * 7} ${185 + i * 12} C ${185 + i * 3} ${170 + i * 8}, ${172 + i * 2} ${160 + i * 5}, ${160 + i} ${150 + i * 5}`
                );
            }


            if (deltaY !== 0) {
                twig.setAttribute("transform", `translate(0 ${deltaY})`);
            }

            svgBranches.appendChild(
                twig
            );

        }

    }

}


/* =========================================================
   LEAVES
========================================================= */

function renderLeaves(
    leafCount,
    growth
) {

    svgLeaves.innerHTML =
        "";


    /*
     * 最低限の葉。
     * 英語タスクを終えるたびに増える。
     */

    const count =
        Math.min(
            450,
            Math.max(0, Math.floor(leafCount * 3))
        );


    if (count === 0) {
        return;
    }


    /*
     * 楕円状の樹冠に配置する。
     *
     * 毎回同じ計算なので、
     * リロードしても位置が変わらない。
     */

    const centerX =
        300;

    const centerY =
        Math.max(
            230,
            185 -
            growth * 0.08
        );


    const radiusX =
        Math.min(
            190,
            75 +
            count * 1.4
        );


    const radiusY =
        Math.min(
            140,
            55 +
            count * 0.9
        );


    for (
        let i = 0;
        i < count;
        i++
    ) {

        /*
         * 黄金角で配置することで
         * 不自然な格子状配置を避ける。
         */

        // use a deterministic pseudo-random function so layout is
        // stable across reloads but appears random
        const pseudo = s => {
            const v = Math.abs(Math.sin(s) * 10000);
            return v - Math.floor(v);
        };

        const aRand = pseudo(i * 12.9898 + count);
        const nRand = pseudo(i * 78.233 + count * 2);
        const rRand = pseudo(i * 39.346 + count * 3);

        const angle =
            i * 2.399963 + (aRand - 0.5) * 0.8;

        const normalized =
            Math.sqrt((i + 0.5) / count) * (0.7 + nRand * 0.6);

        let x =
            centerX +
            Math.cos(angle) *
            radiusX *
            normalized * (0.85 + rRand * 0.3);

        let y =
            centerY +
            Math.sin(angle) *
            radiusY *
            normalized * (0.9 + rRand * 0.2);


        const size =
            9 +
            (i % 4) * 1.5;


        createLeaf(
            x,
            y,
            size,
            i
        );

    }

}


function createLeaf(
    x,
    y,
    size,
    index
) {

    const leaf =
        createSvgElement(
            "path"
        );


    /*
     * 葉っぱの形。
     */

    leaf.setAttribute(
        "d",
        `
            M 0 0
            C
                ${size} ${-size * 0.9},
                ${size * 2} ${-size * 0.4},
                ${size * 2.1} 0

            C
                ${size * 1.2} ${size * 0.9},
                ${size * 0.3} ${size * 1.0},
                0 0
            Z
        `
    );


    leaf.setAttribute(
        "class",
        index % 4 === 0
            ? "leaf leaf-light"
            : "leaf"
    );


    const rotation =
        (index * 47) % 360;

    // wrap leaf in a group so CSS transform on the path
    // doesn't override the translate/rotate positioning
    const group =
        createSvgElement(
            "g"
        );

    group.setAttribute(
        "transform",
        `
            translate(${x} ${y})
            rotate(${rotation})
            scale(0.9)
        `
    );


    leaf.style.animationDelay =
        `${(index % 8) * 0.025}s`;

    group.appendChild(leaf);

    svgLeaves.appendChild(
        group
    );

}


/* =========================================================
   FLOWERS
========================================================= */

function renderFlowers(
    flowerCount,
    growth
) {

    svgFlowers.innerHTML =
        "";


    const count =
        Math.min(
            18,
            flowerCount
        );


    for (
        let i = 0;
        i < count;
        i++
    ) {

        const angle =
            i * 2.399963;


        const radius =
            55 +
            (i % 4) * 28;


        const x =
            300 +
            Math.cos(angle) *
            radius;


        const y =
            155 +
            Math.sin(angle) *
            radius *
            0.55;


        createFlower(
            x,
            y,
            i
        );

    }

}


function createFlower(
    x,
    y,
    index
) {

    const group =
        createSvgElement(
            "g"
        );


    group.setAttribute(
        "transform",
        `
            translate(${x} ${y})
        `
    );


    const petalPositions = [

        [0, -7],

        [7, 0],

        [0, 7],

        [-7, 0]

    ];


    for (
        const [px, py]
        of petalPositions
    ) {

        const petal =
            createSvgElement(
                "circle"
            );


        petal.setAttribute(
            "cx",
            px
        );


        petal.setAttribute(
            "cy",
            py
        );


        petal.setAttribute(
            "r",
            5
        );


        petal.setAttribute(
            "class",
            "flower-petal"
        );


        petal.style.animationDelay =
            `${index * 0.05}s`;


        group.appendChild(
            petal
        );

    }


    const center =
        createSvgElement(
            "circle"
        );


    center.setAttribute(
        "cx",
        "0"
    );


    center.setAttribute(
        "cy",
        "0"
    );


    center.setAttribute(
        "r",
        "3"
    );


    center.setAttribute(
        "class",
        "flower-center"
    );


    group.appendChild(
        center
    );


    svgFlowers.appendChild(
        group
    );

}


/* =========================================================
   SVG UTIL
========================================================= */

function createSvgElement(
    tag
) {

    return document.createElementNS(
        SVG_NS,
        tag
    );

}


/* =========================================================
   GROWTH ANIMATION
========================================================= */

function playGrowthAnimation(
    type
) {

    const stage =
        $("#bonsai-stage");


    const pulse =
        document.createElement(
            "div"
        );


    pulse.className =
        "growth-pulse";


    stage.appendChild(
        pulse
    );


    setTimeout(
        () => {

            pulse.remove();

        },
        1000
    );


    /*
     * 成長した場所を少し強調する。
     */

    if (type === "leaf") {

        flashGroup(
            svgLeaves
        );

    } else if (
        type === "branch"
    ) {

        flashGroup(
            svgBranches
        );

    } else if (
        type === "trunk"
    ) {

        flashGroup(
            svgTrunk
        );

    } else if (
        type === "flower"
    ) {

        flashGroup(
            svgFlowers
        );

    } else {

        flashGroup(
            svgLeaves
        );

    }

}


function flashGroup(
    element
) {

    element.animate(
        [
            {
                opacity: 0.25
            },

            {
                opacity: 1
            },

            {
                opacity: 0.55
            },

            {
                opacity: 1
            }

        ],
        {
            duration: 850,
            easing: "ease-out"
        }
    );

}


/* =========================================================
   GROWTH RESULT
========================================================= */

function showGrowthResult(
    task,
    result
) {

    $("#growth-result-title")
        .textContent =
        task.title;


    $("#growth-result-points")
        .textContent =
        result.growth_points;


    $("#growth-result-message")
        .textContent =
        growthMessage(
            result.growth_type
        );


    $("#growth-result-icon")
        .textContent =
        growthIcon(
            result.growth_type
        );


    growthModal.classList.remove(
        "hidden"
    );

}


function closeGrowthModal() {

    growthModal.classList.add(
        "hidden"
    );

}


function growthIcon(
    type
) {

    switch (type) {

        case "leaf":
            return "葉";

        case "trunk":
            return "幹";

        case "branch":
            return "枝";

        case "flower":
            return "花";

        case "height":
            return "上";

        default:
            return "+";

    }

}


function growthMessage(
    type
) {

    switch (type) {

        case "leaf":
            return "新しい葉が生まれました。";

        case "trunk":
            return "幹が少し太くなりました。";

        case "branch":
            return "新しい枝が伸びました。";

        case "flower":
            return "盆栽に花が咲きました。";

        case "height":
            return "盆栽が少し高くなりました。";

        default:
            return "盆栽が成長しました。";

    }

}


/* =========================================================
   MODAL
========================================================= */

function openTaskModal() {

    taskModal.classList.remove(
        "hidden"
    );


    setTimeout(
        () => {

            $("#task-title")
                .focus();

        },
        50
    );

}


function closeTaskModal() {

    taskModal.classList.add(
        "hidden"
    );


    $("#task-message")
        .textContent =
        "";

}


/* =========================================================
   SCREEN
========================================================= */

function showAuth() {

    authScreen.classList.remove(
        "hidden"
    );

    mainScreen.classList.add(
        "hidden"
    );

}


function showMain() {

    authScreen.classList.add(
        "hidden"
    );

    mainScreen.classList.remove(
        "hidden"
    );

}


/* =========================================================
   DATE
========================================================= */

function setToday() {

    const date =
        new Date();


    const formatter =
        new Intl.DateTimeFormat(
            "ja-JP",
            {
                year: "numeric",
                month: "long",
                day: "numeric",
                weekday: "short"
            }
        );


    $("#today-label")
        .textContent =
        formatter.format(date);

}


function getLocalDateString() {

    const date =
        new Date();


    const year =
        date.getFullYear();


    const month =
        String(
            date.getMonth() + 1
        ).padStart(
            2,
            "0"
        );


    const day =
        String(
            date.getDate()
        ).padStart(
            2,
            "0"
        );


    return (
        `${year}-${month}-${day}`
    );

}


/* =========================================================
   UTILITIES
========================================================= */

function difficultyLabel(
    difficulty
) {

    switch (difficulty) {

        case "light":
            return "軽い";

        case "heavy":
            return "重い";

        default:
            return "普通";

    }

}


function formatDateTime(
    value
) {

    const date =
        new Date(value);


    return new Intl.DateTimeFormat(
        "ja-JP",
        {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        }
    ).format(date);

}


function escapeHtml(
    value
) {

    return String(value)
        .replaceAll(
            "&",
            "&amp;"
        )
        .replaceAll(
            "<",
            "&lt;"
        )
        .replaceAll(
            ">",
            "&gt;"
        )
        .replaceAll(
            '"',
            "&quot;"
        )
        .replaceAll(
            "'",
            "&#039;"
        );

}