const sendEmail = require("../../utils/sendEmail");

describe("sendEmail never delivers to demo/test addresses", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  test("demo and reserved domains are undeliverable; real ones are not", () => {
    const { isUndeliverable } = sendEmail;
    expect(isUndeliverable("ali.raza@novva.demo")).toBe(true);
    expect(isUndeliverable("ALI.RAZA@NOVVA.DEMO")).toBe(true);
    expect(isUndeliverable("someone@example.com")).toBe(true);
    expect(isUndeliverable("visitor@gmail.com")).toBe(false);
    expect(isUndeliverable("student@ucp.edu.pk")).toBe(false);
    process.env.EMAIL_SKIP_DOMAINS = "uni.test, other.test";
    expect(isUndeliverable("x@other.test")).toBe(true);
  });

  test("a demo address is logged even when SMTP is fully configured", async () => {
    process.env.EMAIL_DISABLED = "false";
    process.env.EMAIL_USER = "user";
    process.env.EMAIL_PASS = "pass";
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const res = await sendEmail({ to: "ali.raza@novva.demo", subject: "Hi", html: "<p>x</p>" });
    expect(res).toEqual({ simulated: true });
    expect(log.mock.calls.flat().join(" ")).toContain("Demo/test address");
    log.mockRestore();
  });
});
