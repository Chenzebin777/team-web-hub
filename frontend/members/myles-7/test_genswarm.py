import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

DIST = Path(__file__).resolve().parents[3] / "dist"
ENTRY = "works/myles-7/genswarm/index.html"


def check_layout(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    page.wait_for_timeout(100)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if width < 760:
        page.locator("#quick").click()
        assert page.locator("#controls.open").is_visible()
        page.locator("#closePanel").click()
        page.locator("#detail").click()
        assert page.evaluate("paper.scrollWidth<=paper.clientWidth")
        page.locator("#dismiss").click()
    if width >= 1366:
        assert page.evaluate("document.querySelector('main').getBoundingClientRect().bottom <= innerHeight")
        assert page.evaluate("Array.from(document.querySelectorAll('aside')).every(e => e.scrollHeight <= e.clientHeight)")


def check_principle(page):
    page.locator("#detail").click()
    page.wait_for_function("paper.open && el('fn').textContent.length > 0")
    assert page.evaluate("el('paperAgent').value===String(selected)")
    page.locator("#paperAgent").select_option("1")
    for i in range(4):
        page.locator("#bigGraph button").nth(i).click()
        page.wait_for_function("""i=>skillIndex===i && el('fn').textContent===skillsByScene[key].signatures[i]
           && el('equation').textContent===el('formula').textContent
           && el('currentLaw').textContent.includes('02')""",arg=i)
        assert page.evaluate("paper.scrollWidth<=paper.clientWidth && !el('equation').textContent.includes('NaN')")
    assert page.evaluate("!playing && el('chartAgent').value==='1'")
    page.locator("#hold").click()
    page.wait_for_function("world.t>.2")
    page.locator("#hold").click()
    clock = page.locator("#context").text_content()
    page.wait_for_timeout(100)
    assert page.locator("#context").text_content() == clock
    page.keyboard.press("Escape")
    page.locator("#miniGraph button").nth(2).click()
    page.wait_for_function("skillIndex===2 && el('law').textContent==='最小净间距'")
    assert page.evaluate("el('film').width>0 && el('sequence').width>0")
    page.locator("#method").click()
    page.locator("#dismiss").click()
    assert page.evaluate("!paper.open && !playing")


def check_scene(page, key):
    page.locator(f'[data-key="{key}"]').click()
    page.locator("#play").click()
    assert page.evaluate("!playing && world.k") == key
    assert 5 <= page.locator("#inputs .field").count() <= 7
    for field in page.locator("#inputs input").all():
        name = field.get_attribute("id")
        previous = field.input_value()
        field.press("ArrowRight")
        assert previous != field.input_value(), name
        assert page.evaluate("id => world.p[id] === +el(id).value", name)
    page.locator("#agent").select_option("2")
    assert page.evaluate("selected") == 2
    if key == "shaping":
        for shape in range(4):
            page.locator("#shape").select_option(str(shape))
            assert page.evaluate("new Set(world.robots.map(r=>r.goal.join())).size===world.p.count")
    if key == "encircling":
        point = page.evaluate("""() => {
            const canvas=el('world'),a=canvas.getBoundingClientRect(),s=scaleOf(a.width,a.height)
            return [a.x+a.width/2+world.target[0]*s,a.y+a.height/2-world.target[1]*s]
        }""")
        old = page.evaluate("world.target")
        page.mouse.move(*point)
        page.mouse.down()
        page.mouse.move(point[0]+30, point[1]+20, steps=5)
        page.mouse.up()
        assert page.evaluate("world.target") != old
        page.wait_for_timeout(100)
        assert page.evaluate("el('formula').textContent.includes(fixed(Math.abs(distance(world.robots[selected].pos,world.target)-world.p.radius)))")
    check_principle(page)
    count = page.evaluate("world.obs.length")
    box = page.locator("#world").bounding_box()
    for n in [count + 1, count]:
        page.mouse.click(box["x"] + box["width"]/2 + box["height"]*.36,
                         box["y"] + box["height"]*.14)
        assert page.evaluate("world.obs.length") == n
    page.locator("#restart").click()
    page.wait_for_function("world.t > .15")
    page.locator("#play").click()
    timestamp = page.evaluate("world.t")
    page.wait_for_timeout(100)
    assert page.evaluate("world.t") == timestamp
    assert not page.locator("#replay, #seek").count()
    page.locator("#jump").click()
    page.wait_for_function("visible && charts.every(c => c.canvas.width > 0 && c.value.textContent)")
    assert page.locator("#charts canvas").count() == 4
    page.locator("#chartAgent").select_option("1")
    page.wait_for_function("previousAgent===1 && el('agent').value==='1'")
    page.locator("#windowSize").select_option("15")
    page.locator("#task").hover(position={"x": 48, "y": 65})
    page.wait_for_function("hover!==null && charts.every(c=>c.labels[0].textContent===charts[0].labels[0].textContent)")
    assert page.evaluate("samples.every(s=>s.agents.length===world.p.count && s.agents.flat(2).every(Number.isFinite))")
    assert page.evaluate("charts[0].value.textContent.includes(fixed(samples[0].agents[1][0][0]))")
    page.locator("#freeze").click()
    page.wait_for_function("world.t>0.6")
    page.locator("#freeze").click()
    assert page.evaluate("!playing")
    page.locator("#back").click()
    assert page.evaluate("window.scrollY===0")
    page.locator("#defaults").click()
    assert page.evaluate("world.p.count===defaults(key).count")
    assert page.evaluate("samples[0].time===0 && samples.every(s=>s.agents.length===world.p.count)")
    print(key, "OK")


def run():
    handler = partial(SimpleHTTPRequestHandler, directory=str(DIST))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport=dict(width=1366, height=768))
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.goto(base)
        page.locator(".entry-card").filter(has_text="GenSwarm").click()
        frame = page.frame_locator("#project-page")
        frame.locator("#world").wait_for()
        frame.locator('[data-key="encircling"]').click()
        assert frame.locator("#radius").is_visible()
        frame.locator("#detail").click()
        assert frame.locator("#paper").is_visible()
        frame.locator("#dismiss").click()
        assert page.locator("#project-direct").get_attribute("href") == base + ENTRY
        page.goto(base + ENTRY)
        for key in ["shaping", "flocking", "encircling", "crossing"]:
            check_scene(page, key)
            for width, height in [(1920,1080),(1366,768),(390,844)]:
                check_layout(page, width, height)
            page.set_viewport_size(dict(width=1366,height=768))
        page.locator("#expand").click()
        page.keyboard.press("Escape")
        assert not page.locator("#stage.large").count()
        page.goto((DIST / ENTRY).as_uri())
        page.wait_for_function("world.t>0")
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    run()
