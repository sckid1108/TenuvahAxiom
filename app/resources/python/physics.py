"""Physics formula library: pick a formula, enter the knowns with units, solve for any unknown ('physics' op).

physics: action catalog -> {topics, formulas: [{id, topic, name, latex, vars: [{name, latex, desc, unit, default?, const?}], refs?}]}
         action solve   -> {expr: formula id, unknown, values: {name: text}, unit?} -> {results, steps, bode?}
Inside, everything is SI base units (Pint); answers convert back to the variable's unit or the one asked for.
Each field has a domain: signed (flag ±), strictly positive (flag >0, and every ceil field) or, by default,
nonnegative (a speed, an energy, |Γ| may be exactly 0). SymPy rearranges with positive symbols for the non-signed
fields (the generic case: no spurious −√ branches in the shown steps); every candidate answer is then checked
against its field's domain and against the original equation (both sides defined: v = d/t has no t = 0), and a
nonnegative or signed unknown also tries the boundary 0 directly (E_k = m v²/2 with E_k = 0 gives v = 0).
Spec strings: "description [unit] flags" with flags ± (signed), >0 (strictly positive), Δ (a temperature
difference: 10 °C in or out means 10 K, shown as Δ°C/Δ°F), =default, ceil (round the answer up: filter order).
Each result carries `calc`: the answer as calculator input with its unit ("6 kΩ", "10 K"), checked by parsing it
back, or None when no spelling reads back as the same quantity.
"""
import functools
import math
import re

import numpy as np
import pint
import sympy as sp
from scipy import constants as sc
from sympy.parsing.sympy_parser import convert_xor, parse_expr, standard_transformations

import numfmt
import quantity
from graphing import clean, roots_of
from mathparse import WORDS, CalcError, context
from units import fmt15, parse_quantity, pretty, ureg

CODATA = lambda name: sc.physical_constants[name][0]
# name: (value, unit, description, latex)
CONST = {
    "G": (CODATA("Newtonian constant of gravitation"), "m^3/(kg*s^2)", "gravitational constant", "G"),
    "c": (sc.c, "m/s", "speed of light", "c"),
    "epsilon_0": (CODATA("vacuum electric permittivity"), "F/m", "vacuum permittivity", r"\varepsilon_0"),
    "mu_0": (CODATA("vacuum mag. permeability"), "H/m", "vacuum permeability", r"\mu_0"),
    "k_e": (1 / (4 * math.pi * CODATA("vacuum electric permittivity")), "N*m^2/C^2", "Coulomb constant", "k_e"),
    "k_B": (sc.k, "J/K", "Boltzmann constant", "k_B"),
    "R_u": (sc.R, "J/(mol*K)", "molar gas constant", "R"),
    "N_A": (sc.N_A, "1/mol", "Avogadro constant", "N_A"),
    "h_P": (sc.h, "J*s", "Planck constant", "h"),
    "q_e": (sc.e, "C", "elementary charge", "e"),
    "sigma_SB": (sc.sigma, "W/(m^2*K^4)", "Stefan–Boltzmann constant", r"\sigma"),
    "eta_0": (CODATA("characteristic impedance of vacuum"), "ohm", "impedance of free space", r"\eta_0"),
    "I_ref": (1e-12, "W/m^2", "threshold of hearing", "I_0"),
    "P_mW": (1e-3, "W", "1 mW reference", r"1\,\mathrm{mW}"),
    "P_W": (1.0, "W", "1 W reference", r"1\,\mathrm{W}"),
    "V_1V": (1.0, "V", "1 V reference", r"1\,\mathrm{V}"),
    "V_1uV": (1e-6, "V", "1 µV reference", r"1\,\mathrm{\mu V}"),
    "d_36": (0.127e-3, "m", "diameter of AWG 36 (0.127 mm)", "d_{36}"),
}
LATEX = {"epsilon_r": r"\varepsilon_r", "epsilon": r"\varepsilon", "dt": r"\Delta t", "dT": r"\Delta T", "dL": r"\Delta L", "dV": r"\Delta V", "dP": r"\Delta P", "dI": r"\Delta I",
         "dPhi": r"\Delta\Phi_B", "dU": r"\Delta U", "dv": r"\Delta v", "emf": r"\mathcal{E}", "tau_t": r"\tau", "A_m": "A",
         "lamda_q": r"\lambda", "sigma_q": r"\sigma", "mu_l": r"\mu", "Gamma_m": r"|\Gamma|", "VSWR": r"\mathrm{VSWR}",
         "FSPL": r"\mathrm{FSPL}", "NF": r"\mathrm{NF}", "PF": r"\mathrm{PF}", "MA": r"\mathrm{MA}", "BW": r"\mathrm{BW}",
         "Re": r"\mathrm{Re}", "RL_dB": r"\mathrm{RL}", "ML_dB": r"\mathrm{ML}", "V_dBuV": r"V_{\mathrm{dB\mu V}}", "VF": r"\mathrm{VF}",
         "E_k": "E_k", "E_p": "E_p", "eta": r"\eta", "theta_c": r"\theta_c", "theta_B": r"\theta_B", "f_l": "f", "Q_f": "Q",
         "Q_h": "Q", "Q_r": "Q", "S_a": "S", "L_a": "L", "P_D": "P", "L_h": "L", "I_s": "I", "I_t": "I_t", "G_v": "G", "M_l": "M",
         "R_c": "R", "rho_e": r"\rho", "sigma_e": r"\sigma", "alpha_T": r"\alpha", "alpha_R": r"\alpha", "beta_T": r"\beta",
         "k_t": "k", "k_c": "k", "e_m": r"\varepsilon", "J_d": "J", "G_e": "G", "mu_m": r"\mu", "M_i": "M", "p_d": "p",
         "u_B": "u_B", "u_E": "u_E", "n_c": "n", "t_h": "t", "l_s": "l", "N_r": "N", "p_s": "p", "m_o": "m", "a_s": "a",
         "gamma_a": r"\gamma", "M_m": "M", "F_T": "F_T", "omega_d": r"\omega_d", "phi": r"\varphi", "Phi_B": r"\Phi_B",
         "Phi_E": r"\Phi_E", "G_s": "G", "gamma_s": r"\gamma", "tau_s": r"\tau", "K_b": "K", "beta": r"\beta", "n_g": "n",
         "x_cm": r"x_{\mathrm{cm}}", "I_cm": r"I_{\mathrm{cm}}", "B_w": "B", "R_w": "R", "r_a": "r", "F_n": "F", "C_d": "C_d"}

# Shared meanings; formulas and topics override where a letter means something else.
SYM = {
    "t": "time [s]", "v": "velocity [m/s] ±", "u": "initial velocity [m/s] ±", "a": "acceleration [m/s^2] ±",
    "s": "displacement [m] ±", "d": "distance [m]", "x": "displacement [m] ±", "y": "height [m] ±", "m": "mass [kg]",
    "F": "force [N] ±", "g": "gravitational acceleration [m/s^2] =9.80665 m/s^2", "h": "height [m]", "theta": "angle [deg] ±",
    "r": "radius [m]", "omega": "angular velocity [rad/s] ±", "omega_0": "initial angular velocity [rad/s] ±",
    "alpha": "angular acceleration [rad/s^2] ±", "T": "period [s]", "f": "frequency [Hz]", "P": "power [W] ±", "W": "work [J] ±",
    "E": "energy [J] ±", "E_k": "kinetic energy [J]", "E_p": "potential energy [J] ±", "U": "potential energy [J] ±",
    "p": "momentum [kg*m/s] ±", "I": "current [A] ±", "V": "voltage [V] ±", "R": "resistance [ohm]", "C": "capacitance [F]",
    "L": "inductance [H]", "Q": "charge [C] ±", "q": "charge [C] ±", "B": "magnetic flux density [T]", "lamda": "wavelength [m]",
    "n": "refractive index []", "rho": "density [kg/m^3]", "A": "area [m^2]", "k": "spring constant [N/m]", "l": "length [m]",
    "mu": "coefficient of friction []", "N": "number of turns []", "tau": "torque [N*m] ±", "M": "mass of the central body [kg]",
    "dt": "time interval [s]", "dT": "temperature change [K] ± Δ", "dL": "change in length [m] ±", "D": "diameter [m]",
    "eta": "efficiency []", "epsilon_r": "relative permittivity [] =1", "mu_r": "relative permeability [] =1",
    "rho_e": "resistivity [ohm*m] =1.68e-8 ohm*m", "Z_0": "characteristic impedance [ohm]", "Z_L": "load impedance [ohm]",
    "emf": "EMF [V] ±", "f_c": "cutoff frequency [Hz]", "f_0": "resonant frequency [Hz]", "Q_f": "quality factor []",
    "X_C": "capacitive reactance [ohm]", "X_L": "inductive reactance [ohm]", "phi": "phase angle [deg] ±",
}
TRANSFORMS = standard_transformations + (convert_xor,)
FUNCS = {"sqrt": sp.sqrt, "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "asin": sp.asin, "acos": sp.acos, "atan": sp.atan,
         "exp": sp.exp, "ln": sp.log, "log10": lambda x: sp.log(x, 10), "cosh": sp.cosh, "acosh": sp.acosh, "pi": sp.pi}
# In formulas I is current or moment of inertia; only filter responses (bode H) use I as the imaginary unit.
SPEC = re.compile(r"^(.*?)\s*\[(.*?)\]\s*(.*)$")
numfmt_exp = {**{p: e for e, p in numfmt.SI.items() if p}, "u": -6}
SI_SUFFIX = re.compile(r"^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)([" + "".join(numfmt_exp) + r"])\s*$")

TOPICS, FORMULAS = [], []
_topic = {}


def topic(name, **over):
    TOPICS.append(name)
    _topic.update(name=name, over=over)


def spec_of(name, over):
    text = over.get(name) or _topic["over"].get(name) or SYM.get(name)
    if text is None and name not in CONST:  # m_1 -> "mass 1", R_2 -> "resistance 2"
        base, _, suffix = name.partition("_")
        base_text = over.get(base) or _topic["over"].get(base) or SYM.get(base)
        if base_text and suffix:
            d, u, flags = SPEC.match(base_text).groups()
            text = f"{d} {suffix} [{u}] {flags}"
    if text is None:
        raise KeyError(f"no meaning for symbol {name}")
    desc, unit, flags = SPEC.match(text).groups()
    default = flags.split("=", 1)[1].strip() if "=" in flags else None
    flags = flags.split("=", 1)[0]
    signed, ceil = "±" in flags, "ceil" in flags
    domain = "signed" if signed else "positive" if (">0" in flags or ceil) else "nonnegative"
    return {"desc": desc, "unit": unit, "signed": signed, "domain": domain, "delta": "Δ" in flags, "ceil": ceil, "default": default}


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def F(name, eq, bode=None, **over):
    """One solvable formula. eq is 'lhs = rhs' in calculator syntax over SYM names + CONST names."""
    names = list(dict.fromkeys(n for n in re.findall(r"[A-Za-z_][A-Za-z0-9_]*", eq) if n not in FUNCS))
    FORMULAS.append({"id": slug(_topic["name"] + "-" + name), "topic": _topic["name"], "name": name, "eq": eq, "bode": bode,
                     "names": names, "spec": {n: spec_of(n, over) for n in names if n not in CONST}})


def REF(name, rows, note=""):
    """Reference entry (no solving): rows of (label, latex)."""
    FORMULAS.append({"id": slug(_topic["name"] + "-" + name), "topic": _topic["name"], "name": name, "refs": rows, "note": note})


# ── The library ──────────────────────────────────────────────────────────────
topic("Kinematics")
F("Velocity (constant acceleration)", "v = u + a*t", v="final velocity [m/s] ±")
F("Displacement (constant acceleration)", "s = u*t + a*t^2/2")
F("Velocity and displacement", "v^2 = u^2 + 2*a*s", v="final velocity [m/s] ±")
F("Displacement from average velocity", "s = (u + v)*t/2", v="final velocity [m/s] ±")
F("Average speed", "v = d/t", v="average speed [m/s]")
F("Free-fall speed", "v = sqrt(2*g*h)", v="impact speed [m/s]", h="drop height [m]")
F("Free-fall time", "t = sqrt(2*h/g)", h="drop height [m]")

topic("Projectile motion", v="launch speed [m/s]", theta="launch angle [deg]")
F("Range on level ground", "R = v^2*sin(2*theta)/g", R="horizontal range [m]")
F("Maximum height", "H = v^2*sin(theta)^2/(2*g)", H="maximum height [m]")
F("Time of flight", "T = 2*v*sin(theta)/g", T="time of flight [s]")
F("Horizontal position", "x = v*cos(theta)*t", x="horizontal distance [m]")
F("Vertical position", "y = v*sin(theta)*t - g*t^2/2")

topic("Forces")
F("Newton's second law", "F = m*a")
F("Weight", "W = m*g", W="weight [N]")
F("Friction", "F_f = mu*N", F_f="friction force [N]", N="normal force [N]")
F("Normal force on an incline", "N = m*g*cos(theta)", N="normal force [N]", theta="incline angle [deg]")
F("Acceleration down an incline", "a = g*(sin(theta) - mu*cos(theta))", theta="incline angle [deg]")
F("Tension (accelerating hanging mass)", "F_T = m*(g + a)", F_T="tension [N]")
F("Drag force", "F_d = rho*v^2*C_d*A/2", F_d="drag force [N]", rho="fluid density [kg/m^3] =1.225 kg/m^3",
  C_d="drag coefficient []", v="speed [m/s]", A="frontal area [m^2]")
F("Terminal velocity", "v = sqrt(2*m*g/(rho*A*C_d))", v="terminal speed [m/s]", rho="fluid density [kg/m^3] =1.225 kg/m^3",
  C_d="drag coefficient []", A="frontal area [m^2]")

topic("Work, energy and power")
F("Work", "W = F*d*cos(theta)", F="force [N]")
F("Kinetic energy", "E_k = m*v^2/2")
F("Gravitational potential energy", "E_p = m*g*h", h="height [m] ±")
F("Elastic potential energy", "E_p = k*x^2/2", E_p="stored energy [J]")
F("Work–energy theorem", "W = m*(v^2 - u^2)/2", v="final velocity [m/s] ±")
F("Power", "P = W/t")
F("Power from force and velocity", "P = F*v")
F("Efficiency", "eta = P_out/P_in", P_out="output power [W]", P_in="input power [W]")
F("Mass–energy equivalence", "E = m*c^2", E="energy [J]")

topic("Momentum and collisions")
F("Momentum", "p = m*v")
F("Impulse", "J = F*dt", J="impulse [N*s] ±")
F("Impulse–momentum theorem", "F*dt = m*(v - u)", v="final velocity [m/s] ±")
F("Perfectly inelastic collision", "v = (m_1*u_1 + m_2*u_2)/(m_1 + m_2)", v="common final velocity [m/s] ±")
F("Elastic collision, object 1", "v_1 = ((m_1 - m_2)*u_1 + 2*m_2*u_2)/(m_1 + m_2)", v_1="final velocity 1 [m/s] ±")
F("Elastic collision, object 2", "v_2 = ((m_2 - m_1)*u_2 + 2*m_1*u_1)/(m_1 + m_2)", v_2="final velocity 2 [m/s] ±")
F("Rocket equation", "dv = v_e*ln(m_0/m_f)", dv="change in velocity [m/s]", v_e="exhaust velocity [m/s]",
  m_0="initial mass [kg]", m_f="final mass [kg]")

topic("Circular motion")
F("Centripetal acceleration", "a_c = v^2/r", a_c="centripetal acceleration [m/s^2]", v="speed [m/s]")
F("Centripetal force", "F_c = m*v^2/r", F_c="centripetal force [N]", v="speed [m/s]")
F("Tangential speed", "v = omega*r", v="tangential speed [m/s] ±")
F("Angular velocity from period", "omega = 2*pi/T", omega="angular velocity [rad/s]")
F("Frequency and period", "f = 1/T")
F("Banked curve without friction", "tan(theta) = v^2/(r*g)", theta="bank angle [deg]", v="speed [m/s]")

topic("Rotation", I="moment of inertia [kg*m^2]")
F("Torque", "tau = r*F*sin(theta)", r="lever arm [m]", F="force [N]")
F("Newton's second law for rotation", "tau = I*alpha")
F("Angular momentum", "L_a = I*omega", L_a="angular momentum [kg*m^2/s] ±")
F("Rotational kinetic energy", "E_k = I*omega^2/2")
F("Angular velocity (constant α)", "omega = omega_0 + alpha*t")
F("Angle turned (constant α)", "phi = omega_0*t + alpha*t^2/2", phi="angle turned [rad] ±")
F("Rotational power", "P = tau*omega")

topic("Moments of inertia", I="moment of inertia [kg*m^2]")
F("Solid sphere", "I = 2*m*r^2/5")
F("Hollow sphere", "I = 2*m*r^2/3")
F("Solid cylinder or disc", "I = m*r^2/2")
F("Hoop or thin ring", "I = m*r^2")
F("Rod about its centre", "I = m*l^2/12")
F("Rod about one end", "I = m*l^2/3")
F("Rectangular plate about its centre", "I = m*(w^2 + l^2)/12", w="width [m]")
F("Parallel axis theorem", "I = I_cm + m*d^2", I_cm="moment about the centre of mass [kg*m^2]", d="distance between axes [m]")

topic("Gravitation", r="distance between centres [m]")
F("Newton's law of gravitation", "F = G*m_1*m_2/r^2", F="gravitational force [N]")
F("Surface gravity", "g = G*M/r^2", g="gravitational acceleration [m/s^2]", r="radius of the body [m]")
F("Circular orbital speed", "v = sqrt(G*M/r)", v="orbital speed [m/s]", r="orbit radius [m]")
F("Escape velocity", "v = sqrt(2*G*M/r)", v="escape speed [m/s]")
F("Kepler's third law", "T^2 = 4*pi^2*r^3/(G*M)", T="orbital period [s]", r="semi-major axis [m]")
F("Gravitational potential energy", "U = -G*M*m/r")

topic("Simple machines")
F("Mechanical advantage", "MA = F_out/F_in", MA="mechanical advantage []", F_out="load force [N]", F_in="effort force [N]")
F("Law of the lever", "F_1*d_1 = F_2*d_2", F_1="effort [N]", d_1="effort arm [m]", F_2="load [N]", d_2="load arm [m]")
F("Inclined plane", "MA = l/h", MA="mechanical advantage []", l="slope length [m]")
F("Wheel and axle", "MA = R_w/r_a", MA="mechanical advantage []", R_w="wheel radius [m]", r_a="axle radius [m]")
F("Ideal pulley system", "F_in = F_out/N_r", F_in="effort force [N]", F_out="load force [N]", N_r="supporting rope segments []")
F("Screw", "MA = 2*pi*l/p_s", MA="mechanical advantage []", l="lever arm [m]", p_s="thread pitch [m]")
F("Gear ratio", "omega_1*N_1 = omega_2*N_2", omega_1="speed of gear 1 [rad/s]", omega_2="speed of gear 2 [rad/s]",
  N_1="teeth on gear 1 []", N_2="teeth on gear 2 []")

topic("Oscillations")
F("Hooke's law", "F = k*x", F="spring force [N]", x="extension [m]")
F("Mass on a spring: period", "T = 2*pi*sqrt(m/k)")
F("Simple pendulum: period", "T = 2*pi*sqrt(l/g)", l="pendulum length [m]")
F("Physical pendulum: period", "T = 2*pi*sqrt(I/(m*g*d))", I="moment of inertia [kg*m^2]", d="pivot to centre of mass [m]")
F("Spring angular frequency", "omega = sqrt(k/m)", omega="angular frequency [rad/s]")
F("SHM displacement", "x = A_m*cos(omega*t + phi)", A_m="amplitude [m]", omega="angular frequency [rad/s]", phi="phase [rad] ±")
F("SHM maximum speed", "v = A_m*omega", v="maximum speed [m/s]", A_m="amplitude [m]", omega="angular frequency [rad/s]")
F("Damped angular frequency", "omega_d = sqrt(omega_0^2 - (b/(2*m))^2)", omega_d="damped angular frequency [rad/s]",
  omega_0="natural angular frequency [rad/s]", b="damping coefficient [kg/s]")

topic("Centre of mass")
F("Two masses", "x_cm = (m_1*x_1 + m_2*x_2)/(m_1 + m_2)", x_cm="centre of mass [m] ±", x_1="position 1 [m] ±", x_2="position 2 [m] ±")
F("Three masses", "x_cm = (m_1*x_1 + m_2*x_2 + m_3*x_3)/(m_1 + m_2 + m_3)", x_cm="centre of mass [m] ±",
  x_1="position 1 [m] ±", x_2="position 2 [m] ±", x_3="position 3 [m] ±")

topic("Stress and strain", sigma="stress [Pa]", epsilon="strain []", E="Young's modulus [Pa]", A="cross-section area [m^2]",
      l="original length [m]", F="force [N]")
F("Stress", "sigma = F/A")
F("Strain", "epsilon = dL/l", dL="change in length [m]")
F("Young's modulus", "E = sigma/epsilon")
F("Elongation under load", "dL = F*l/(A*E)", dL="change in length [m]")
F("Shear stress", "tau_s = G_s*gamma_s", tau_s="shear stress [Pa]", G_s="shear modulus [Pa]", gamma_s="shear strain []")
F("Bulk modulus", "K_b = dP*V/dV", K_b="bulk modulus [Pa]", dP="pressure change [Pa]", V="volume [m^3]", dV="volume change [m^3]")
F("Thermal stress", "sigma = E*alpha_T*dT", alpha_T="expansion coefficient [1/K]", dT="temperature change [K] Δ")

topic("Fluids", P="pressure [Pa]", rho="fluid density [kg/m^3] =1000 kg/m^3", V="volume [m^3]")
F("Pressure", "P = F/A", F="force [N]")
F("Hydrostatic pressure", "P = P_0 + rho*g*h", P_0="surface pressure [Pa] =101325 Pa", h="depth [m]")
F("Buoyant force", "F_b = rho*V*g", F_b="buoyant force [N]", V="displaced volume [m^3]")
F("Continuity equation", "A_1*v_1 = A_2*v_2", v_1="speed 1 [m/s]", v_2="speed 2 [m/s]")
F("Volume flow rate", "Q_v = A*v", Q_v="flow rate [m^3/s]", v="flow speed [m/s]")
F("Bernoulli's equation", "P_1 + rho*v_1^2/2 + rho*g*h_1 = P_2 + rho*v_2^2/2 + rho*g*h_2", v_1="speed 1 [m/s]",
  v_2="speed 2 [m/s]", h_1="height 1 [m] ±", h_2="height 2 [m] ±")
F("Torricelli's law", "v = sqrt(2*g*h)", v="outflow speed [m/s]", h="depth of the opening [m]")
F("Reynolds number", "Re = rho*v*D/eta", Re="Reynolds number []", v="flow speed [m/s]", D="pipe diameter [m]",
  eta="dynamic viscosity [Pa*s] =1.002e-3 Pa*s")
F("Poiseuille flow", "Q_v = pi*r^4*dP/(8*eta*l)", Q_v="flow rate [m^3/s]", r="pipe radius [m]", dP="pressure difference [Pa]",
  eta="dynamic viscosity [Pa*s] =1.002e-3 Pa*s", l="pipe length [m]")
F("Stokes drag", "F_d = 6*pi*eta*r*v", F_d="drag force [N]", eta="dynamic viscosity [Pa*s] =1.002e-3 Pa*s", r="sphere radius [m]",
  v="speed [m/s]")

topic("Heat and gases", P="pressure [Pa]", V="volume [m^3]", T="temperature [K] >0")  # absolute temperatures: above 0 K
F("Ideal gas law", "P*V = n*R_u*T", n="amount of substance [mol]")
F("Ideal gas law (molecules)", "P*V = N*k_B*T", N="number of molecules []")
F("Heat and temperature change", "Q_h = m*c_p*dT", Q_h="heat [J] ±", c_p="specific heat capacity [J/(kg*K)] =4186 J/(kg*K)")
F("Latent heat", "Q_h = m*L_h", Q_h="heat [J]", L_h="specific latent heat [J/kg] =2.26e6 J/kg")
F("Heat conduction", "P = k_t*A*dT/d", P="heat flow [W]", k_t="thermal conductivity [W/(m*K)]", d="thickness [m]")
F("Stefan–Boltzmann radiation", "P = e_m*sigma_SB*A*T^4", P="radiated power [W]", e_m="emissivity [] =1")
F("Linear thermal expansion", "dL = alpha_T*l*dT", alpha_T="expansion coefficient [1/K]")
F("Volume thermal expansion", "dV = beta_T*V*dT", dV="volume change [m^3] ±", beta_T="volume expansion coefficient [1/K]")
F("Carnot efficiency", "eta = 1 - T_c/T_h", T_c="cold reservoir temperature [K] >0", T_h="hot reservoir temperature [K] >0")
F("First law of thermodynamics", "dU = Q_h - W", dU="change in internal energy [J] ±", Q_h="heat added [J] ±", W="work done by the system [J] ±")
F("Mean kinetic energy of a molecule", "E_k = 3*k_B*T/2")
F("RMS speed of gas molecules", "v = sqrt(3*k_B*T/m)", v="RMS speed [m/s]", m="molecule mass [kg]")
F("Newton's law of cooling", "T = T_a + (T_0 - T_a)*exp(-k_c*t)", T_a="ambient temperature [K] >0", T_0="initial temperature [K] >0",
  k_c="cooling constant [1/s]")

topic("Waves and sound", v="wave speed [m/s]")
F("Wave speed", "v = f*lamda")
F("Wave on a string", "v = sqrt(F_T/mu_l)", F_T="string tension [N]", mu_l="linear density [kg/m]")
F("String or open pipe harmonics", "f = n*v/(2*l)", n="harmonic number []", l="length [m]")
F("Closed pipe harmonics", "f = n*v/(4*l)", n="harmonic number (odd) []", l="pipe length [m]")
F("Doppler effect", "f_o = f*(v + v_o)/(v - v_s)", f_o="observed frequency [Hz]", f="source frequency [Hz]",
  v="speed of sound [m/s] =343 m/s", v_o="observer speed towards the source [m/s] ±", v_s="source speed towards the observer [m/s] ±")
F("Sound intensity level", "beta = 10*log10(I_s/I_ref)", beta="sound level in dB []", I_s="intensity [W/m^2]")
F("Intensity of a point source", "I_s = P/(4*pi*r^2)", I_s="intensity [W/m^2]", P="source power [W]", r="distance [m]")
F("Beat frequency", "f_b = f_1 - f_2", f_b="beat frequency [Hz]", f_1="higher frequency [Hz]", f_2="lower frequency [Hz]")
F("Speed of sound in a gas", "v = sqrt(gamma_a*R_u*T/M_m)", v="speed of sound [m/s]", gamma_a="adiabatic index [] =1.4",
  T="temperature [K] >0", M_m="molar mass [kg/mol] =0.0289647 kg/mol")
F("Photon energy", "E = h_P*f", E="photon energy [J]")
F("Photon energy from wavelength", "E = h_P*c/lamda", E="photon energy [J]")
F("de Broglie wavelength", "lamda = h_P/p", p="momentum [kg*m/s]")

topic("Optics", n="refractive index []")
F("Thin lens equation", "1/f_l = 1/d_o + 1/d_i", f_l="focal length [m] ±", d_o="object distance [m]", d_i="image distance [m] ±")
F("Magnification", "M_l = -d_i/d_o", M_l="magnification [] ±", d_i="image distance [m] ±", d_o="object distance [m]")
F("Lens maker's equation", "1/f_l = (n - 1)*(1/R_1 - 1/R_2)", f_l="focal length [m] ±", R_1="radius of surface 1 [m] ±",
  R_2="radius of surface 2 [m] ±")
F("Mirror focal length", "f_l = R_c/2", f_l="focal length [m] ±", R_c="radius of curvature [m] ±")
F("Snell's law", "n_1*sin(theta_1) = n_2*sin(theta_2)", n_1="index of medium 1 []", n_2="index of medium 2 []",
  theta_1="angle of incidence [deg]", theta_2="angle of refraction [deg]")
F("Critical angle", "sin(theta_c) = n_2/n_1", theta_c="critical angle [deg]", n_1="index of the denser medium []",
  n_2="index of the other medium []")
F("Brewster's angle", "tan(theta_B) = n_2/n_1", theta_B="Brewster angle [deg]", n_1="index of medium 1 []", n_2="index of medium 2 []")
F("Refractive index", "n = c/v", v="speed of light in the medium [m/s]")
F("Lens power", "P_D = 1/f_l", P_D="optical power [1/m] ±", f_l="focal length [m] ±")
F("Double slit or grating maxima", "d*sin(theta) = m_o*lamda", d="slit spacing [m]", theta="angle [deg]", m_o="order []")
F("Single slit minima", "a_s*sin(theta) = m_o*lamda", a_s="slit width [m]", theta="angle [deg]", m_o="order []")
F("Malus's law", "I_t = I_s*cos(theta)^2", I_t="transmitted intensity [W/m^2]", I_s="incident intensity [W/m^2]",
  theta="angle between polarisers [deg]")
F("Rayleigh criterion", "theta = 1.22*lamda/D", theta="angular resolution [deg]", D="aperture diameter [m]")

topic("Electrostatics", E="electric field [V/m] ±", r="distance [m]")
F("Coulomb's law", "F = k_e*q_1*q_2/r^2")
F("Field of a point charge", "E = k_e*q/r^2")
F("Potential of a point charge", "V = k_e*q/r", V="electric potential [V] ±")
F("Potential energy of two charges", "U = k_e*q_1*q_2/r")
F("Force on a charge in a field", "F = q*E")
F("Uniform field between plates", "E = V/d", d="plate separation [m]")
F("Gauss's law (flux)", "Phi_E = Q/epsilon_0", Phi_E="electric flux [V*m] ±", Q="enclosed charge [C] ±")
F("Field of a line charge", "E = lamda_q/(2*pi*epsilon_0*r)", lamda_q="linear charge density [C/m] ±")
F("Field of a sheet of charge", "E = sigma_q/(2*epsilon_0)", sigma_q="surface charge density [C/m^2] ±")
F("Field outside a charged sphere", "E = Q/(4*pi*epsilon_0*r^2)", r="distance from the centre [m]")
F("Work moving a charge", "W = q*V", V="potential difference [V] ±")
F("Electric dipole moment", "p_d = q*d", p_d="dipole moment [C*m]", q="charge [C]", d="separation [m]")
F("Electric field energy density", "u_E = epsilon_0*E^2/2", u_E="energy density [J/m^3]")

topic("Magnetism")
F("Lorentz force on a moving charge", "F = q*v*B*sin(theta)")
F("Force on a current-carrying wire", "F = B*I*l*sin(theta)", l="wire length [m]")
F("Long straight wire (Biot–Savart)", "B = mu_0*I/(2*pi*r)", I="current [A]", r="distance from the wire [m]")
F("Centre of a circular loop", "B = mu_0*N*I/(2*r)", I="current [A]", r="loop radius [m]")
F("Solenoid (Ampère's law)", "B = mu_0*N*I/l", I="current [A]", l="solenoid length [m]")
F("Toroid", "B = mu_0*N*I/(2*pi*r)", I="current [A]", r="mean radius [m]")
F("Force between parallel wires", "F = mu_0*I_1*I_2*l/(2*pi*d)", l="wire length [m]", d="wire spacing [m]")
F("Magnetic flux", "Phi_B = B*A*cos(theta)", Phi_B="magnetic flux [Wb] ±")
F("Faraday's law (average EMF)", "emf = -N*dPhi/dt", emf="induced EMF [V] ±", dPhi="change in flux [Wb] ±")
F("Motional EMF", "emf = B*l*v", emf="induced EMF [V] ±", l="rod length [m]")
F("Cyclotron radius", "r = m*v/(q*B)", q="charge magnitude [C]", v="speed [m/s]")
F("Cyclotron frequency", "f = q*B/(2*pi*m)", q="charge magnitude [C]")
F("Hall voltage", "V_H = I*B/(n_c*q_e*t_h)", V_H="Hall voltage [V] ±", n_c="carrier density [1/m^3]", t_h="conductor thickness [m]")
F("Magnetic energy density", "u_B = B^2/(2*mu_0)", u_B="energy density [J/m^3]")
F("Poynting vector magnitude", "S = E*B/mu_0", S="power flux [W/m^2]", E="electric field [V/m]")
F("Intensity of an EM wave", "I_s = c*epsilon_0*E_0^2/2", I_s="intensity [W/m^2]", E_0="peak electric field [V/m]")
F("Fields in a plane wave", "E = c*B", E="electric field [V/m]")
F("Magnetic moment of a loop", "mu_m = N*I*A", mu_m="magnetic moment [A*m^2]", I="current [A]", A="loop area [m^2]")

topic("Maxwell's equations")
REF("Gauss's law", [("Point (differential) form", r"\nabla\cdot\mathbf{E}=\frac{\rho}{\varepsilon_0}"),
                    ("Integral form", r"\oint_S \mathbf{E}\cdot d\mathbf{A}=\frac{Q_{\mathrm{enc}}}{\varepsilon_0}")],
    "Electric flux out of a closed surface equals the enclosed charge over ε₀.")
REF("Gauss's law for magnetism", [("Point (differential) form", r"\nabla\cdot\mathbf{B}=0"),
                                  ("Integral form", r"\oint_S \mathbf{B}\cdot d\mathbf{A}=0")],
    "There are no magnetic monopoles: net magnetic flux out of any closed surface is zero.")
REF("Faraday's law", [("Point (differential) form", r"\nabla\times\mathbf{E}=-\frac{\partial\mathbf{B}}{\partial t}"),
                      ("Integral form", r"\oint_C \mathbf{E}\cdot d\boldsymbol{\ell}=-\frac{d\Phi_B}{dt}")],
    "A changing magnetic flux induces a circulating electric field (EMF).")
REF("Ampère–Maxwell law", [("Point (differential) form", r"\nabla\times\mathbf{B}=\mu_0\mathbf{J}+\mu_0\varepsilon_0\frac{\partial\mathbf{E}}{\partial t}"),
                           ("Integral form", r"\oint_C \mathbf{B}\cdot d\boldsymbol{\ell}=\mu_0 I_{\mathrm{enc}}+\mu_0\varepsilon_0\frac{d\Phi_E}{dt}")],
    "Currents and changing electric flux produce a circulating magnetic field.")
REF("Lorentz force", [("Force on a charge", r"\mathbf{F}=q\left(\mathbf{E}+\mathbf{v}\times\mathbf{B}\right)")])
REF("Continuity equation", [("Point form", r"\nabla\cdot\mathbf{J}=-\frac{\partial\rho}{\partial t}"),
                            ("Integral form", r"\oint_S \mathbf{J}\cdot d\mathbf{A}=-\frac{dQ_{\mathrm{enc}}}{dt}")],
    "Charge is conserved.")
REF("Wave speed in vacuum", [("From the constants", r"c=\frac{1}{\sqrt{\mu_0\varepsilon_0}}")])

topic("Capacitors and inductors")
F("Capacitance", "C = Q/V", Q="charge [C]", V="voltage [V]")
F("Parallel-plate capacitor", "C = epsilon_0*epsilon_r*A/d", A="plate area [m^2]", d="plate separation [m]")
F("Cylindrical capacitor", "C = 2*pi*epsilon_0*epsilon_r*l/ln(b_r/a_r)", a_r="inner radius [m]", b_r="outer radius [m]")
F("Energy in a capacitor", "U = C*V^2/2", U="stored energy [J]", V="voltage [V]")
F("Capacitors in series", "C = C_1*C_2/(C_1 + C_2)", C="total capacitance [F]")
F("Capacitors in parallel", "C = C_1 + C_2", C="total capacitance [F]")
F("Capacitor current", "I = C*dV/dt", dV="voltage change [V] ±")
F("Inductor voltage", "V = L*dI/dt", dI="current change [A] ±")
F("Solenoid inductance", "L = mu_0*mu_r*N^2*A/l", A="cross-section area [m^2]", l="coil length [m]")
F("Energy in an inductor", "U = L*I^2/2", U="stored energy [J]", I="current [A]")
F("Inductors in series", "L = L_1 + L_2", L="total inductance [H]")
F("Inductors in parallel", "L = L_1*L_2/(L_1 + L_2)", L="total inductance [H]")
F("Mutual inductance EMF", "emf = M_i*dI/dt", M_i="mutual inductance [H]", dI="current change in the other coil [A] ±")

topic("DC circuits")
F("Ohm's law", "V = I*R")
F("Power from voltage and current", "P = V*I")
F("Power from current and resistance", "P = I^2*R")
F("Power from voltage and resistance", "P = V^2/R")
F("Resistors in series", "R = R_1 + R_2", R="total resistance [ohm]")
F("Resistors in parallel", "R = R_1*R_2/(R_1 + R_2)", R="total resistance [ohm]")
F("Voltage divider", "V_out = V_in*R_2/(R_1 + R_2)", V_out="output voltage (across R₂) [V] ±", V_in="input voltage [V] ±")
F("Current divider", "I_1 = I*R_2/(R_1 + R_2)", I_1="current through R₁ [A] ±", I="total current [A] ±")
F("Wheatstone bridge (balanced)", "R_x = R_2*R_3/R_1", R_x="unknown resistance [ohm]")
F("Thevenin resistance", "R_th = V_oc/I_sc", R_th="Thevenin resistance [ohm]", V_oc="open-circuit voltage [V]", I_sc="short-circuit current [A]")
F("Load current from a Thevenin source", "I_L = V_th/(R_th + R_L)", I_L="load current [A] ±", V_th="Thevenin voltage [V] ±",
  R_th="Thevenin resistance [ohm]", R_L="load resistance [ohm]")
F("Norton current", "I_N = V_th/R_th", I_N="Norton current [A] ±", V_th="Thevenin voltage [V] ±", R_th="Thevenin resistance [ohm]")
F("Maximum power transfer", "P_max = V_th^2/(4*R_th)", P_max="maximum load power [W]", V_th="Thevenin voltage [V]",
  R_th="Thevenin resistance [ohm]")
F("Battery with internal resistance", "V = emf - I*r_i", V="terminal voltage [V] ±", emf="EMF [V] ±", r_i="internal resistance [ohm]")
F("Charge from current", "Q = I*t")
F("Energy from power", "E = P*t")
REF("Kirchhoff's laws", [("Current law (KCL) at a node", r"\sum_k I_k = 0"), ("Voltage law (KVL) around a loop", r"\sum_k V_k = 0")],
    "Currents into a node sum to zero; voltages around a closed loop sum to zero.")

topic("AC circuits", V_rms="RMS voltage [V]", I_rms="RMS current [A]")
F("Capacitive reactance", "X_C = 1/(2*pi*f*C)")
F("Inductive reactance", "X_L = 2*pi*f*L")
F("Series RLC impedance", "Z = sqrt(R^2 + (X_L - X_C)^2)", Z="impedance magnitude [ohm]")
F("Series RLC phase angle", "tan(phi) = (X_L - X_C)/R")
F("RMS from peak (sine)", "V_rms = V_p/sqrt(2)", V_p="peak voltage [V]")
F("Real power", "P = V_rms*I_rms*cos(phi)", P="real power [W]")
F("Reactive power", "Q_r = V_rms*I_rms*sin(phi)", Q_r="reactive power (var) [V*A] ±")
F("Apparent power", "S_a = V_rms*I_rms", S_a="apparent power [V*A]")
F("Power factor", "PF = P/S_a", PF="power factor []", P="real power [W]", S_a="apparent power [V*A]")
F("Power triangle", "S_a^2 = P^2 + Q_r^2", S_a="apparent power [V*A]", P="real power [W]", Q_r="reactive power (var) [V*A] ±")
F("Resonant frequency", "f_0 = 1/(2*pi*sqrt(L*C))")
F("Quality factor (series RLC)", "Q_f = sqrt(L/C)/R")
F("Bandwidth", "BW = f_0/Q_f", BW="bandwidth [Hz]")
F("Angular frequency", "omega = 2*pi*f", omega="angular frequency [rad/s]")
F("RC time constant", "tau_t = R*C", tau_t="time constant [s]")
F("RL time constant", "tau_t = L/R", tau_t="time constant [s]")
F("RC charging", "V = V_0*(1 - exp(-t/(R*C)))", V="capacitor voltage [V]", V_0="supply voltage [V]")
F("RC discharging", "V = V_0*exp(-t/(R*C))", V="capacitor voltage [V]", V_0="initial voltage [V]")
F("RL current rise", "I = I_0*(1 - exp(-R*t/L))", I="current [A]", I_0="final current [A]")
F("Transformer voltage ratio", "V_2/V_1 = N_2/N_1", V_1="primary voltage [V]", V_2="secondary voltage [V]",
  N_1="primary turns []", N_2="secondary turns []")
F("Transformer current ratio", "I_2/I_1 = N_1/N_2", I_1="primary current [A]", I_2="secondary current [A]",
  N_1="primary turns []", N_2="secondary turns []")
F("Reflected impedance", "Z_1 = Z_2*(N_1/N_2)^2", Z_1="impedance seen at the primary [ohm]", Z_2="load on the secondary [ohm]",
  N_1="primary turns []", N_2="secondary turns []")

LOW1 = {"H": "1/(1 + I*f/f_c)", "center": "f_c"}
HIGH1 = {"H": "(I*f/f_c)/(1 + I*f/f_c)", "center": "f_c"}
RLC_CENTER = "1/(2*pi*sqrt(L*C))"
topic("Filters and amplifiers")
F("RC low-pass cutoff", "f_c = 1/(2*pi*R*C)", bode=LOW1)
F("RC high-pass cutoff", "f_c = 1/(2*pi*R*C)", bode=HIGH1)
F("RL low-pass cutoff", "f_c = R/(2*pi*L)", bode=LOW1)
F("RL high-pass cutoff", "f_c = R/(2*pi*L)", bode=HIGH1)
F("Series RLC band-pass (output across R)", "Q_f = sqrt(L/C)/R",
  bode={"H": "R/(R + I*(2*pi*f*L - 1/(2*pi*f*C)))", "center": RLC_CENTER})
F("Series RLC band-stop (output across L and C)", "Q_f = sqrt(L/C)/R",
  bode={"H": "I*(2*pi*f*L - 1/(2*pi*f*C))/(R + I*(2*pi*f*L - 1/(2*pi*f*C)))", "center": RLC_CENTER})
F("Series RLC low-pass (output across C)", "Q_f = sqrt(L/C)/R",
  bode={"H": "1/(1 - (2*pi*f)^2*L*C + I*2*pi*f*R*C)", "center": RLC_CENTER})
F("Butterworth low-pass order", "A_s = 10*log10(1 + (f_s/f_c)^(2*n))", bode="butter", A_s="stopband attenuation in dB []",
  f_s="stopband frequency [Hz]", f_c="cutoff (−3 dB) frequency [Hz]", n="filter order [] ceil")
F("Chebyshev type I low-pass order", "A_s = 10*log10(1 + (10^(R_p/10) - 1)*cosh(n*acosh(f_s/f_c))^2)", bode="cheby1",
  A_s="stopband attenuation in dB []", R_p="passband ripple in dB [] =1", f_s="stopband frequency [Hz]",
  f_c="passband edge frequency [Hz]", n="filter order [] ceil")
F("Butterworth prototype element", "g_k = 2*sin((2*k - 1)*pi/(2*n))", g_k="normalised element value []", k="element number []",
  n="filter order []")
F("Sallen–Key low-pass (unity gain)", "f_c = 1/(2*pi*sqrt(R_1*R_2*C_1*C_2))",
  bode={"H": "1/(1 - (2*pi*f)^2*R_1*R_2*C_1*C_2 + I*2*pi*f*C_2*(R_1 + R_2))", "center": "f_c"})
F("Non-inverting amplifier gain", "G_v = 1 + R_f/R_g", G_v="voltage gain []", R_f="feedback resistor [ohm]", R_g="resistor to ground [ohm]")
F("Inverting amplifier gain", "G_v = -R_f/R_in", G_v="voltage gain [] ±", R_f="feedback resistor [ohm]", R_in="input resistor [ohm]")

topic("RF and transmission lines")
F("Reflection coefficient (resistive load)", "Gamma = (Z_L - Z_0)/(Z_L + Z_0)", Gamma="reflection coefficient [] ±")
F("VSWR", "VSWR = (1 + Gamma_m)/(1 - Gamma_m)", VSWR="voltage standing wave ratio []", Gamma_m="|Γ| []")
F("Return loss", "RL_dB = -20*log10(Gamma_m)", RL_dB="return loss in dB []", Gamma_m="|Γ| []")
F("Mismatch loss", "ML_dB = -10*log10(1 - Gamma_m^2)", ML_dB="mismatch loss in dB []", Gamma_m="|Γ| []")
F("Quarter-wave transformer", "Z_0^2 = Z_in*Z_L", Z_0="transformer line impedance [ohm]", Z_in="input impedance [ohm]")
F("Coaxial line impedance", "Z_0 = eta_0/(2*pi*sqrt(epsilon_r))*ln(D_o/d_i)", D_o="shield inner diameter [m]",
  d_i="centre conductor diameter [m]")
F("Lossless line impedance", "Z_0 = sqrt(L_p/C_p)", L_p="inductance per length [H/m]", C_p="capacitance per length [F/m]")
F("Velocity factor", "VF = 1/sqrt(epsilon_r)", VF="velocity factor []")
F("Wavelength in a line", "lamda = c/(f*sqrt(epsilon_r))")
F("Half-wave dipole length", "l = c/(2*f)", l="dipole length (free space) [m]")
F("Skin depth", "delta = sqrt(rho_e/(pi*f*mu_0*mu_r))", delta="skin depth [m]")
F("Friis transmission equation", "P_r = P_t*G_t*G_r*(lamda/(4*pi*d))^2", P_r="received power [W]", P_t="transmitted power [W]",
  G_t="transmit gain (linear) []", G_r="receive gain (linear) []")
F("Free-space path loss", "FSPL = 20*log10(4*pi*d*f/c)", FSPL="path loss in dB [] ±")

topic("Decibels and noise")
F("Power ratio in dB", "G_dB = 10*log10(P_2/P_1)", G_dB="gain in dB [] ±", P_1="input power [W]", P_2="output power [W]")
F("Voltage ratio in dB", "G_dB = 20*log10(V_2/V_1)", G_dB="gain in dB [] ±", V_1="input voltage [V]", V_2="output voltage [V]")
F("dBm", "P_dBm = 10*log10(P/P_mW)", P_dBm="power in dBm [] ±", P="power [W]")
F("dBW", "P_dBW = 10*log10(P/P_W)", P_dBW="power in dBW [] ±", P="power [W]")
F("dBV", "V_dBV = 20*log10(V/V_1V)", V_dBV="voltage in dBV [] ±", V="RMS voltage [V]")
F("dBµV", "V_dBuV = 20*log10(V/V_1uV)", V_dBuV="voltage in dBµV [] ±", V="RMS voltage [V]")
F("dBm from voltage across a load", "P_dBm = 10*log10(V^2/(R*P_mW))", P_dBm="power in dBm [] ±", V="RMS voltage [V]",
  R="load resistance [ohm] =50 ohm")
F("Thermal noise power", "P_n = k_B*T*B_w", P_n="noise power [W]", T="temperature [K] >0 =290 K", B_w="bandwidth [Hz]")
F("Thermal noise voltage", "V_n = sqrt(4*k_B*T*R*B_w)", V_n="RMS noise voltage [V]", T="temperature [K] >0 =290 K", B_w="bandwidth [Hz]")
F("Noise figure", "NF = 10*log10(F_n)", NF="noise figure in dB []", F_n="noise factor (linear) []")

topic("Wires and materials")
F("Resistance of a wire", "R = rho_e*l/A", A="cross-section area [m^2]")
F("Resistance and temperature", "R = R_0*(1 + alpha_R*(T - T_0))", R_0="resistance at T₀ [ohm]",
  alpha_R="temperature coefficient [1/K] =0.00393 1/K", T="temperature [K] >0", T_0="reference temperature [K] >0 =293.15 K")
F("AWG wire diameter", "d = d_36*92^((36 - n_g)/39)", d="wire diameter [m]", n_g="AWG gauge number [] ±")
F("Wire cross-section area", "A = pi*d^2/4", d="wire diameter [m]")
F("Conductance", "G_e = 1/R", G_e="conductance [S]")
F("Conductivity", "sigma_e = 1/rho_e", sigma_e="conductivity [S/m]")
F("Current density", "J_d = I/A", J_d="current density [A/m^2]", I="current [A]")
F("Drift velocity", "v = I/(n_c*q_e*A)", v="drift velocity [m/s]", I="current [A]", n_c="carrier density [1/m^3] =8.5e28 1/m^3")
F("Voltage drop on a cable run", "V = I*rho_e*2*l/A", V="voltage drop [V]", I="current [A]", l="one-way cable length [m]",
  A="conductor cross-section [m^2]")

BY_ID = {f["id"]: f for f in FORMULAS}


# ── Symbolic machinery ───────────────────────────────────────────────────────
def symbols(f):
    # Positive (not nonnegative) for every non-signed field, also those whose domain includes 0: with nonnegative
    # symbols SymPy keeps −√ branches (d = ±2√(A/π)) in the shown rearrangement. The boundary 0 is handled by
    # in_domain + the direct boundary check in op_physics, against the original equation.
    return {n: sp.Symbol(n, real=True) if n not in CONST and f["spec"][n]["signed"] else sp.Symbol(n, positive=True)
            for n in f["names"]}


@functools.cache
def equation(fid):
    f = BY_ID[fid]
    syms = symbols(f)
    lhs, rhs = f["eq"].split("=")
    # Formula text is ours (trusted), so the full SymPy namespace is fine; evaluate=False needs Add/Mul/Pow.
    parse = lambda s, ev: parse_expr(s, local_dict=syms, global_dict={**vars(sp), **FUNCS}, transformations=TRANSFORMS, evaluate=ev)
    eq = (parse(lhs, True), parse(rhs, True))
    shown = (parse(lhs, False), parse(rhs, False))
    return syms, eq, shown


def latex_of(e, syms):
    names = {s: LATEX.get(n, CONST[n][3] if n in CONST else None) for n, s in syms.items()}
    s = sp.latex(e, order="none", ln_notation=True, symbol_names={s: v for s, v in names.items() if v})
    return re.sub(r"(?<![\w}])1 \\frac\{1\}", r"\\frac{1}", s)  # unevaluated 1/x prints as "1 \frac{1}{x}"


@functools.cache
def rearranged(fid, unknown):
    """Symbolic solutions for the unknown, or None if SymPy can't (or only gives implicit/conditional forms)."""
    syms, (lhs, rhs), _ = equation(fid)
    try:
        sols = sp.solve(sp.Eq(lhs, rhs), syms[unknown])
    except (NotImplementedError, ValueError, TypeError):
        return None
    sols = [s for s in sols if not s.has(sp.Piecewise, sp.LambertW)] if sols else sols
    return sols or None


def unit_of(spec):
    return ureg().Unit(spec["unit"]) if spec["unit"] else ureg().dimensionless


def si(unit):
    return ureg().Quantity(1, unit).to_base_units().units


def read_value(text, name, spec, req):
    """Order: SI suffix (4.7k) -> calculator syntax (numbers, variables) in the variable's unit -> Pint ('20 km/h')."""
    q = None
    ctx = context(req)
    m = SI_SUFFIX.match(text)
    if m:  # 4.7k, 220n: SI prefix on the field's own unit (as SI display shows it), unless the letter is a unit that fits (5m of length)
        try:
            fits = ureg().Unit(m.group(2)).dimensionality == unit_of(spec).dimensionality
        except (pint.PintError, ValueError, AttributeError):
            fits = False
        if not fits:  # wins over a user variable named k: "4.7*k" still multiplies
            q = ureg().Quantity(float(m.group(1)) * 10.0 ** numfmt_exp[m.group(2)], unit_of(spec))
    # ponytail: calculator syntax only when every word is a known name ("0 degC" would parse as 0·d·e·g·C = 0);
    # a user variable named like a unit (m, s) wins over the unit.
    if q is None and set(WORDS.findall(text)) <= (ctx.defs.keys() | ctx.ns.keys() | {"π"}):
        try:
            v = ctx.expr(text)
            if quantity.has_units(v):  # a variable with a unit (R = 4.7 kΩ): SI value + unit, converted below
                value, d = quantity.separate(v)
                if value.is_number and value.is_real:
                    q = ureg().Quantity(float(value), quantity.unit_text(d))
            elif v.is_number and v.is_real:
                # A bare number is in the field's unit (30 = 30°). Anything computed (pi/6, a variable holding
                # 30 deg) is an angle in the app's angle unit, as everywhere else in the calculator.
                said = text + " " + " ".join(ctx.defs.get(w, "") for w in WORDS.findall(text))  # with the variables it uses
                computed = str(unit_of(spec)) in ("degree", "radian") and bool(re.search(r"pi|π|°|deg|rad|grad|turn|rev|arc", said))
                q = ureg().Quantity(float(v), {"rad": "radian", "deg": "degree", "grad": "grade"}[req.get("angle", "rad")] if computed else unit_of(spec))
        except CalcError:
            pass
    if q is None:
        q = parse_quantity(re.sub(r"Δ\s*°?\s*([CF])\b", r"delta_deg\1", text) if spec["delta"] else text)
        if spec["delta"] and str(q.units) in ("degree_Celsius", "degree_Fahrenheit"):
            q = ureg().Quantity(q.magnitude, "delta_" + str(q.units))  # a temperature change of 10 °C is 10 K (18 °F too)
        if not q.dimensionless and not spec["unit"]:
            raise CalcError(f"{spec['desc'].capitalize()} has no unit")
    try:
        value = float(q.to(si(spec["unit"] or "")).magnitude)
        if not math.isfinite(value):
            raise CalcError("Overflow")
        return value
    except pint.DimensionalityError:
        raise CalcError(f"{spec['desc'].capitalize()} needs a unit like {pretty(unit_of(spec))}, not {pretty(q.units)}")


def in_domain(v, domain):
    return domain == "signed" or v > 0 or (v == 0 and domain == "nonnegative")


def numeric_roots(f, domain):
    """Fallback when SymPy can't rearrange: bracket sign changes on a log grid (with the boundary 0 when the
    domain has it), then brentq. A root exactly at 0 is the caller's boundary check (equation_holds)."""
    grid = np.logspace(-15, 15, 1201)
    if domain == "signed":
        grid = np.concatenate([-grid[::-1], [0.0], grid])
    elif domain == "nonnegative":
        grid = np.concatenate([[0.0], grid])
    with np.errstate(all="ignore"):
        ys = np.array([f(x) for x in grid], dtype=float)
    return roots_of(f, grid, ys, lambda ya, yb: 1e-6 * (1 + abs(ya) + abs(yb)), exact_zeros=False, xtol=1e-300, rtol=1e-14)


def op_physics(req):
    action = req.get("action")
    if action == "catalog":
        return catalog()
    if action != "solve":
        raise CalcError("Unknown physics action")
    f = BY_ID.get(req.get("expr"))
    if not f or "refs" in f:
        raise CalcError("Unknown formula")
    unknown = req.get("unknown")
    if unknown not in f["spec"]:
        raise CalcError("Pick the quantity to solve for")
    syms, (lhs, rhs), _ = equation(f["id"])
    values = req.get("values") or {}
    subs = {syms[n]: ureg().Quantity(CONST[n][0], CONST[n][1]).to_base_units().magnitude for n in f["names"] if n in CONST}
    shown = []
    for n, spec in f["spec"].items():
        if n == unknown:
            continue
        text = (values.get(n) or "").strip() or spec["default"]
        if not text:
            raise CalcError(f"Enter {spec['desc']} ({n})")
        subs[syms[n]] = read_value(text, n, spec, req)
        shown.append((n, text))
    spec = f["spec"][unknown]
    x = syms[unknown]
    sols = rearranged(f["id"], unknown)
    found = []
    if sols:
        for s in sols:
            try:
                z = complex(sp.N(s.subs(subs), 20))
            except (TypeError, ValueError):
                continue
            if abs(z.imag) <= 1e-9 * max(1.0, abs(z.real)) and math.isfinite(z.real):
                found.append(z.real)
    else:
        g = sp.lambdify(x, (lhs - rhs).subs(subs), "numpy")
        found = numeric_roots(lambda v: float(np.real(g(v))), spec["domain"])
    # Same domain as the grid; the original equation must be defined there (v = d/t with d = 0: t = 0 is 0/0)
    found = [float(v) + 0.0 for v in found if in_domain(v, spec["domain"]) and equation_holds(f["id"], subs, x, v, defined_only=True)]
    if spec["domain"] != "positive" and not any(v == 0 for v in found) and equation_holds(f["id"], subs, x, 0.0):
        found.append(0.0)  # the boundary: v = 0 when E_k = 0, |Γ| = 0 when VSWR = 1 (positive symbols can't give it)
    found = sorted({f"{v:.12g}": v for v in found}.values())  # de-duplicate at 12 digits, keep full precision
    if not found:
        raise CalcError("No real solution with these values")
    out_unit = (req.get("unit") or "").strip() or spec["unit"]
    if spec["delta"]:
        out_unit = delta_unit(out_unit)
    si_unit = si(spec["unit"] or "")
    results = []
    for v in found:
        q = ureg().Quantity(v, si_unit)
        try:
            q = q.to(out_unit or "")
            if str(q.units) in ("degree_Celsius", "degree_Fahrenheit"):  # 273.15000000000003 K is 0 °C, not 5.7e-14 °C
                q = ureg().Quantity(float(f"{v:.15g}"), si_unit).to(q.units)
        except pint.DimensionalityError:
            raise CalcError(f"Answer unit {out_unit} doesn't fit {spec['desc']} ({pretty(unit_of(spec))})")
        except pint.UndefinedUnitError:
            raise CalcError(f"Unknown unit: {out_unit}")
        u = pretty(q.units)
        results.append({"si": repr(v), "value": fmt15(q.magnitude, req), "unit": u,
                        "text": (fmt15(q.magnitude, req) + ("" if u == "°" else " ") + u).strip(),
                        "calc": calc_text(v, q, si_unit, spec["delta"], req)})
    steps = [{"text": "Formula", "latex": latex_of(sp.Eq(*equation(f["id"])[2], evaluate=False), syms)}]
    if sols:
        steps.append({"text": f"Solve for the {spec['desc']}", "latex": r"\quad ".join(latex_of(sp.Eq(x, s, evaluate=False), syms) for s in sols)})
    else:
        steps.append({"text": f"Solved for the {spec['desc']} numerically (no closed form)"})
    steps.append({"text": "Substitute (converted to SI units): " + ", ".join(f"{n} = {t}" for n, t in shown)})
    if spec["delta"]:
        k = found[0]
        steps.append({"text": f"{unknown} is a temperature difference: {fmt15(k, req)} K = {fmt15(k, req)} Δ°C = {fmt15(k * 1.8, req)} Δ°F"})
    if spec["ceil"]:
        steps.append({"text": f"Round up: {unknown} = {filter_order(found[0])} (it must be a whole number)"})
    out = {"title": f["name"], "unknown": unknown, "latex_unknown": latex_of(x, syms), "results": results, "steps": steps}
    if f.get("bode"):
        known = {s.name: float(v) for s, v in subs.items()}
        known[unknown] = found[0]
        try:
            out["bode"] = bode(f["bode"], known, unknown)
        except PlotUnavailable as e:  # the calculation stands; say why there's no curve rather than draw a wrong one
            out["bode_note"] = str(e)
            steps.append({"text": str(e)})
    return out


class PlotUnavailable(Exception):
    pass


def filter_order(n):
    """The whole filter order a design needs: the one the Round up step shows and the Bode plot uses."""
    return max(1, math.ceil(n - 1e-9))


@functools.cache
def sides(fid):
    """The original equation's two sides as mpmath functions of every symbol (IEEE-faithful: 0/0 and 1/0 raise, log 0 is
    −∞; arbitrary exponent range, so a large Chebyshev cosh doesn't overflow). SymPy's subs isn't: once d = 0 is in,
    d/t is already 0 before t = 0 arrives."""
    syms, (lhs, rhs), _ = equation(fid)
    order = list(syms.values())
    return order, [sp.lambdify(order, side, "mpmath") for side in (lhs, rhs)]


def equation_holds(fid, subs, x, v, defined_only=False):
    """Both sides of the original equation are defined and finite at x = v, and (unless defined_only) equal."""
    order, fns = sides(fid)
    at = {**subs, x: v}
    try:
        a, b = (complex(fn(*[at[s] for s in order])) for fn in fns)
    except (TypeError, ValueError, ZeroDivisionError, OverflowError, KeyError):
        return False
    if not all(math.isfinite(c.real) and math.isfinite(c.imag) for c in (a, b)):
        return False
    return defined_only or a == b or abs(a - b) <= 1e-9 * (abs(a) + abs(b))


def delta_unit(text):
    """An answer unit for a temperature difference: °C/°F (degC, celsius, Δ°C…) become Pint's delta units."""
    t = re.sub(r"^Δ\s*°?\s*([CF])$", r"delta_deg\1", text.strip())
    try:
        u = str(ureg().Unit(t))
    except (pint.PintError, ValueError, AttributeError, TypeError):
        return text  # q.to reports it
    return "delta_" + u if u in ("degree_Celsius", "degree_Fahrenheit") else t


CALC_SYMBOL = {"°C": "degC", "°F": "degF", "l": "L", "ml": "mL", "µl": "µL", "μl": "μL"}
ANGLE_RAD = {"rad": 1.0, "deg": math.pi / 180, "grad": math.pi / 200}


def calc_unit_text(units):
    """Pint units as the calculator's unit rule reads them: kΩ, m/s^2, J/kg/K, s^-1*K^-1 (no brackets, no ·, no ²)."""
    pos, neg = [], []
    for name, p in units._units.items():
        sym = ureg().get_symbol(name)
        sym = CALC_SYMBOL.get(sym, sym)
        p = int(p) if float(p).is_integer() else float(p)
        (pos if p > 0 else neg).append((sym, abs(p)))
    power = lambda s, p: s if p == 1 else f"{s}^{p}"
    if not pos:
        return "*".join(power(s, -p) for s, p in neg)
    return "*".join(power(s, p) for s, p in pos) + "".join("/" + power(s, p) for s, p in neg)


def calc_reads(text, v, si_unit, req):
    """Does the calculator read text as v (SI) in si_unit? Parsed by the calculator's own parser, in the request's
    angle unit (an angle or rad/s comes back as a number in that unit)."""
    angle = req.get("angle", "rad")
    try:
        e = context({"angle": angle}).expr(text)
        if isinstance(e, sp.Basic):  # an angle mark left in (value 1) by the unit rule while it's parsed
            e = e.xreplace({s: sp.Integer(1) for s in e.free_symbols if s.name == "_angle"})
        value, d = quantity.separate(e) if quantity.has_units(e) else (e, {})
        if not (value.is_number and value.is_real):
            return False
        got = {s.name: sp.Rational(p) for s, p in d.items()}
        dims = ureg().Quantity(1, si_unit).dimensionality
        want = {quantity.BASE[k]: sp.Rational(str(p)) for k, p in dims.items()}
        want_v = v / ANGLE_RAD[angle] ** si_unit._units.get("radian", 0)
        if float(value) == 0 and want_v == 0:
            return True  # 0 J is the right text even where the calculator's 0 drops the unit
        return got == want and math.isclose(float(value), want_v, rel_tol=1e-9)
    except Exception:  # noqa: BLE001 — any failure to read it back means: no reusable value
        return False


def calc_text(v, q, si_unit, delta, req):
    """The answer as calculator input with its unit: the shown unit if the calculator reads it ("6 kΩ", "-263.15 degC"),
    else SI ("6000 Ω" -> base units). A temperature difference is kelvin: "10 K" (Δ°C has no calculator spelling,
    and 10 degC would be the absolute 283.15 K). None if no text reads back as the same quantity."""
    tries = [] if delta else [(q.magnitude, q.units)]
    tries.append((v, si_unit))
    for mag, units in tries:
        unit = calc_unit_text(units) if units._units else ""
        text = f"{float(mag):.15g}" + (" " + unit if unit else "")
        if calc_reads(text, v, si_unit, req):
            return text
    return None


def bode(spec, v, solved=None):
    """Frequency response for filter formulas: magnitude (dB) and phase (degrees) over four decades."""
    if spec in ("butter", "cheby1"):
        return order_bode(spec, v, solved)
    syms = {n: sp.Symbol(n) for n in set(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", spec["H"] + spec["center"])) - set(FUNCS) - {"I"}}
    p = lambda s: parse_expr(s, local_dict=syms, global_dict={**vars(sp), **FUNCS, "I": sp.I}, transformations=TRANSFORMS)
    given = {syms[n]: v[n] for n in syms if n in v}
    center = float(p(spec["center"]).subs(given))
    fs = np.logspace(math.log10(center) - 2, math.log10(center) + 2, 400)
    H = sp.lambdify(syms["f"], p(spec["H"]).subs(given), "numpy")(fs + 0j)
    with np.errstate(divide="ignore"):
        mag = 20 * np.log10(np.abs(H))
    phase = np.degrees(np.unwrap(np.angle(H)))
    return {"f": fs.tolist(), "mag": clean(mag), "phase": clean(phase)}


BODE_MAX_ORDER = 1000  # 400 frequencies x n poles; the sums below stay accurate at any order, this bounds the work


def order_bode(spec, v, solved):
    """Butterworth / Chebyshev I response of the designed whole order (the Round up step's n), from the analytic
    poles as sums of logs and angles: no polynomial coefficients, so no overflow or cancellation at any order
    (SciPy's butter/freqs needed a clamp at 20, which drew a different filter than the one designed).
    Normalised s = j f/f_c; Butterworth poles on the unit circle; Chebyshev poles on an ellipse with
    ε² = 10^(R_p/10) − 1, μ = asinh(1/ε)/n, gain ∏|p_k| (÷ √(1 + ε²) for even n: the ripple's lower edge at DC).
    Includes f_c and f_s exactly, so the curve can be read at the design's own edges."""
    if solved != "n" and abs(v["n"] - round(v["n"])) > 1e-9:  # a given order: plot that one, so it must be whole
        raise PlotUnavailable("No Bode plot: the filter order must be a whole number")
    n = filter_order(v["n"])
    if n > BODE_MAX_ORDER:
        raise PlotUnavailable(f"No Bode plot: order {n} is above {BODE_MAX_ORDER}")
    fc = v["f_c"]
    lo, hi = math.log10(fc) - 2, math.log10(fc) + 2
    fs = np.logspace(lo, hi, 400)
    fs = np.unique(np.concatenate([fs, [f for f in (fc, v.get("f_s")) if f and 10 ** lo <= f <= 10 ** hi]]))
    theta = (2 * np.arange(1, n + 1) - 1) * math.pi / (2 * n)
    if spec == "butter":
        poles, log_gain = -np.sin(theta) + 1j * np.cos(theta), 0.0
    else:
        eps2 = 10 ** (v["R_p"] / 10) - 1
        mu = math.asinh(1 / math.sqrt(eps2)) / n
        poles = -math.sinh(mu) * np.sin(theta) + 1j * math.cosh(mu) * np.cos(theta)
        log_gain = float(np.sum(np.log(np.abs(poles)))) - (0.5 * math.log1p(eps2) if n % 2 == 0 else 0.0)
    d = 1j * (fs / fc)[:, None] - poles[None, :]  # Re(d) > 0: each angle stays in (−90°, 90°), no unwrapping
    mag = 20 / math.log(10) * (log_gain - np.sum(np.log(np.abs(d)), axis=1))
    phase = -np.degrees(np.sum(np.angle(d), axis=1))
    return {"f": fs.tolist(), "mag": clean(mag), "phase": clean(phase), "order": n}


@functools.cache
def catalog():
    formulas = []
    for f in FORMULAS:
        if "refs" in f:
            formulas.append({"id": f["id"], "topic": f["topic"], "name": f["name"], "refs": [list(r) for r in f["refs"]], "note": f["note"]})
            continue
        syms, _, shown = equation(f["id"])
        vars_ = []
        for n in f["names"]:
            if n in CONST:
                val, unit, desc, _ = CONST[n]
                vars_.append({"name": n, "latex": latex_of(syms[n], syms), "desc": desc, "const": True,
                              "value": f"{val:.10g} {pretty(ureg().Unit(unit))}"})
            else:
                s = f["spec"][n]
                vars_.append({"name": n, "latex": latex_of(syms[n], syms), "desc": s["desc"], "unit": pretty(unit_of(s)),
                              "default": s["default"]})
        formulas.append({"id": f["id"], "topic": f["topic"], "name": f["name"], "latex": latex_of(sp.Eq(*shown, evaluate=False), syms),
                         "vars": vars_, "bode": bool(f.get("bode"))})
    return {"topics": TOPICS, "formulas": formulas}


def selftest(full=False):
    import random
    ids = [f["id"] for f in FORMULAS]
    assert len(ids) == len(set(ids)), "duplicate formula ids"
    Q = ureg().Quantity
    for f in FORMULAS:  # every formula is dimensionally consistent (Pint raises on m - s)
        if "refs" in f:
            continue
        syms, (lhs, rhs), _ = equation(f["id"])
        args = [Q(CONST[n][0], CONST[n][1]) if n in CONST else Q(1.3 + 0.07 * i, unit_of(f["spec"][n])) for i, n in enumerate(f["names"])]
        try:
            with np.errstate(all="ignore"):  # values are arbitrary (log of a negative is fine here); only units matter
                sp.lambdify([syms[n] for n in f["names"]], lhs - rhs, "numpy")(*args)
        except pint.DimensionalityError as e:
            raise AssertionError(f"{f['id']}: {e}")
    cat = catalog()
    assert len(cat["formulas"]) > 150 and "Maxwell's equations" in cat["topics"]
    r = lambda fid, unknown, unit="", **values: op_physics({"action": "solve", "expr": fid, "unknown": unknown, "values": values, "unit": unit})
    v = r("kinematics-velocity-constant-acceleration", "v", u="3 m/s", a="2", t="5 s")
    assert v["results"][0]["text"] == "13 m/s"
    assert r("kinematics-velocity-constant-acceleration", "v", u="36 km/h", a="2", t="5")["results"][0]["text"] == "20 m/s"
    s = r("kinematics-displacement-constant-acceleration", "t", u="0", a="9.8", s="19.6")   # quadratic: the negative root is dropped
    assert [x["text"] for x in s["results"]] == ["2 s"]
    assert r("dc-circuits-ohm-s-law", "R", V="12", I="2 mA", unit="kΩ")["results"][0]["text"] == "6 kΩ"
    assert r("heat-and-gases-ideal-gas-law", "V", P="1 atm", n="1", T="0 degC", unit="L")["results"][0]["value"].startswith("22.413969")
    assert r("heat-and-gases-heat-and-temperature-change", "Q_h", m="1", dT="10 degC", c_p="4186")["results"][0]["text"] == "41860 J"
    # °C inside a unit is a step, a mil is a length: 0.5 W/(m·K) · 1 m² · 10 K / 0.254 mm
    q = [r("heat-and-gases-heat-conduction", "P", k_t=k, A="1", dT="10", d=d)["results"][0]["value"] for k, d in (("0.5 W/(m*°C)", "10 mil"), ("0.5", "0.254 mm"))]
    assert q[0] == q[1], q
    assert r("forces-weight", "W", m="10")["results"][0]["text"] == "98.0665 N"   # g default
    proj = r("projectile-motion-range-on-level-ground", "theta", R="10", v="10 m/s")
    assert len(proj["results"]) == 2 and proj["results"][0]["text"].endswith("°")   # both launch angles
    b = r("filters-and-amplifiers-rc-low-pass-cutoff", "f_c", R="1 kohm", C="1 uF")
    assert b["results"][0]["text"] == "159.154943091895 Hz" and len(b["bode"]["f"]) == 400
    i = min(range(400), key=lambda k: abs(b["bode"]["f"][k] - 159.154943091895))
    assert abs(b["bode"]["mag"][i] + 3.0103) < 0.05                                 # −3 dB at the cutoff
    n = r("filters-and-amplifiers-butterworth-low-pass-order", "n", A_s="40", f_s="2 kHz", f_c="1 kHz")
    assert n["results"][0]["value"].startswith("6.64") and "Round up: n = 7" in n["steps"][-1]["text"]
    c = r("filters-and-amplifiers-chebyshev-type-i-low-pass-order", "n", A_s="40", f_s="2 kHz", f_c="1 kHz")
    assert c["results"][0]["value"].startswith("4.5") and "bode" in c
    assert r("dc-circuits-ohm-s-law", "V", I="2m", R="4.7k")["results"][0]["text"] == "9.4 V"          # SI suffixes
    k = {"action": "solve", "expr": "dc-circuits-ohm-s-law", "unknown": "V", "vars": [{"name": "k", "value": "500"}]}
    assert op_physics(dict(k, values={"I": "2 mA", "R": "4.7k"}))["results"][0]["text"] == "9.4 V"     # suffix beats variable k
    assert op_physics(dict(k, values={"I": "2 mA", "R": "4.7*k"}))["results"][0]["text"] == "4.7 V"   # explicit product uses it
    rv = dict(k, vars=[{"name": "Rx", "value": "4.7 kΩ"}, {"name": "Ix", "value": "2 mA"}])
    assert op_physics(dict(rv, values={"I": "Ix", "R": "Rx"}))["results"][0]["text"] == "9.4 V"          # variables with units
    try:
        op_physics(dict(rv, values={"I": "Rx", "R": "Rx"}))
        raise AssertionError("ohms accepted as a current")
    except CalcError as e:
        assert str(e).startswith("Current needs a unit like A"), str(e)
    assert r("kinematics-average-speed", "v", d="5m", t="2")["results"][0]["text"] == "2.5 m/s"        # m fits a length: metres
    awg = r("wires-and-materials-awg-wire-diameter", "d", n_g="12", unit="mm")
    assert awg["results"][0]["value"].startswith("2.05")
    for bad, msg in [(dict(fid="dc-circuits-ohm-s-law", unknown="V", I="2 m"), "Current needs a unit like A, not m"),
                     (dict(fid="dc-circuits-ohm-s-law", unknown="V", I="2"), "Enter resistance (R)"),
                     (dict(fid="optics-critical-angle", unknown="theta_c", n_1="1", n_2="1.5"), "No real solution with these values")]:
        try:
            r(bad.pop("fid"), bad.pop("unknown"), **bad)
            raise AssertionError(msg)
        except CalcError as e:
            assert str(e) == msg, (msg, str(e))
    # A temperature difference stays a difference both ways (Pint delta units): 10 K = 10 Δ°C = 18 Δ°F, never −263.15 °C
    heat = "heat-and-gases-heat-and-temperature-change"
    for q_h, unit, want in [("41860 J", "degC", "10 Δ°C"), ("41860 J", "°F", "18 Δ°F"), ("41860 J", "", "10 K"),
                            ("-41860 J", "degC", "-10 Δ°C"), ("-41860 J", "degF", "-18 Δ°F"), ("41860 J", "delta_degF", "18 Δ°F")]:
        res = r(heat, "dT", unit, Q_h=q_h, m="1 kg", c_p="4186 J/(kg*K)")
        assert res["results"][0]["text"] == want and res["results"][0]["calc"] == ("-10 K" if q_h[0] == "-" else "10 K"), (unit, res["results"])
        assert any("temperature difference" in s_["text"] for s_ in res["steps"])
    for given in ("10 degC", "18 degF", "10 delta_degC", "18 delta_degF", "10 Δ°C", "10 K"):   # explicit delta units in
        assert r(heat, "Q_h", m="1", c_p="4186", dT=given)["results"][0]["text"] == "41860 J", given
    assert r(heat, "Q_h", m="1", c_p="4186", dT="-18 degF")["results"][0]["text"] == "-41860 J"
    cool = r("heat-and-gases-newton-s-law-of-cooling", "T", "degC", T_a="300 K", T_0="273.15 K", k_c="1", t="0")  # absolute: control
    assert cool["results"][0]["text"] == "0 °C" and cool["results"][0]["calc"] == "0 degC", cool["results"]
    # Valid zero answers (exact roots at the domain boundary); undefined divisions stay errors; both signed roots stay
    assert r("work-energy-and-power-kinetic-energy", "E_k", m="1 kg", v="0")["results"][0]["text"] == "0 J"
    assert [x["text"] for x in r("work-energy-and-power-kinetic-energy", "v", m="1 kg", E_k="0")["results"]] == ["0 m/s"]
    assert [x["si"] for x in r("rf-and-transmission-lines-vswr", "Gamma_m", VSWR="1")["results"]] == ["0.0"]
    assert [x["si"] for x in r("rf-and-transmission-lines-mismatch-loss", "Gamma_m", ML_dB="0")["results"]] == ["0.0"]   # numeric-free boundary
    assert r("kinematics-average-speed", "v", d="0", t="2")["results"][0]["text"] == "0 m/s"
    assert [x["text"] for x in r("kinematics-velocity-and-displacement", "v", u="3", a="2", s="4")["results"]] == ["-5 m/s", "5 m/s"]
    assert [x["text"] for x in r("kinematics-velocity-and-displacement", "v", u="0", a="2", s="0")["results"]] == ["0 m/s"]
    for bad, msg in [(dict(fid="kinematics-average-speed", unknown="t", d="0", v="5"), "No real solution with these values"),   # v = 0/0
                     (dict(fid="kinematics-average-speed", unknown="v", d="5", t="0"), "No real solution with these values"),   # 5/0
                     (dict(fid="rf-and-transmission-lines-return-loss", unknown="RL_dB", Gamma_m="0"), "No real solution with these values"),
                     (dict(fid="heat-and-gases-mean-kinetic-energy-of-a-molecule", unknown="T", E_k="0"), "No real solution with these values")]:
        try:
            r(bad.pop("fid"), bad.pop("unknown"), **bad)
            raise AssertionError(msg)
        except CalcError as e:
            assert str(e) == msg, (msg, str(e))
    assert in_domain(0, "nonnegative") and not in_domain(0, "positive") and in_domain(-1, "signed") and not in_domain(-1, "nonnegative")
    assert spec_of("v", {"v": "speed [m/s]"})["domain"] == "nonnegative" and BY_ID[heat]["spec"]["dT"]["delta"]
    assert BY_ID["heat-and-gases-ideal-gas-law"]["spec"]["T"]["domain"] == "positive"
    # Bode of an order design: the plotted order is the Round up order, below/at/above the old clamp of 20, and the
    # curve meets the defining formula at both edges (|H|² = 1/(1 + ε² T_n²(f/f_c)), T_n = cosh(n acosh x) past the edge)
    butter_A = lambda n, x: 10 * math.log10(1 + x ** (2 * n))
    cheby_A = lambda n, x, rp=1: 10 * math.log10(1 + (10 ** (rp / 10) - 1) * math.cosh(n * math.acosh(x)) ** 2)
    for fid, A_of, edge, cases in [
            ("filters-and-amplifiers-butterworth-low-pass-order", butter_A, -10 * math.log10(2), [("40", "2 kHz", 7), ("117", "2 kHz", 20), ("60", "1.1 kHz", 73)]),
            ("filters-and-amplifiers-chebyshev-type-i-low-pass-order", cheby_A, -1.0, [("40", "2 kHz", 5), ("65", "1.1 kHz", 20), ("80", "1.1 kHz", 24)])]:
        for a_s, f_s, order in cases:
            res = r(fid, "n", A_s=a_s, f_s=f_s, f_c="1 kHz")
            assert f"Round up: n = {order} " in res["steps"][-1]["text"] and res["bode"]["order"] == order, (fid, a_s, res["steps"][-1])
            at = lambda f: res["bode"]["mag"][res["bode"]["f"].index(f)]
            x = float(f_s.split()[0])
            assert abs(at(1000.0) - edge) < 1e-6 and abs(at(x * 1000) + A_of(order, x)) < 1e-6 * A_of(order, x), (fid, order, at(x * 1000))
            assert at(x * 1000) <= -float(a_s)   # the whole order meets the asked attenuation
    huge = r("filters-and-amplifiers-butterworth-low-pass-order", "n", A_s="300", f_s="1.01 kHz", f_c="1 kHz")
    assert "bode" not in huge and huge["bode_note"].startswith("No Bode plot: order 3472") and huge["results"][0]["value"].startswith("3471.1")
    half = r("filters-and-amplifiers-butterworth-low-pass-order", "A_s", n="6.5", f_s="2 kHz", f_c="1 kHz")
    assert "bode" not in half and "whole number" in half["bode_note"]
    # calc: each answer as calculator input with its unit, read back by the calculator to the same quantity
    import calc_helper
    ev = lambda text, angle="rad": calc_helper.handle({"op": "evaluate", "expr": text, "bits": 64, "notation": "normal", "complexForm": "rect",
                                                        "angle": angle, "vars": [], "ans": None})
    assert r("dc-circuits-ohm-s-law", "R", V="12", I="2 mA", unit="kΩ")["results"][0]["calc"] == "6 kΩ"
    assert ev("6 kΩ * 2 mA")["result"]["numeric"] == "12 V"
    kmh = r("kinematics-velocity-constant-acceleration", "v", "km/h", u="3 m/s", a="2", t="5 s")["results"][0]
    assert kmh["calc"] == "46.8 km/h" and ev(kmh["calc"] + " to m/s")["result"]["numeric"] == "13 m/s"
    assert ev(r(heat, "dT", "degF", Q_h="41860 J", m="1", c_p="4186")["results"][0]["calc"])["result"]["numeric"] == "10 K"
    theta = r("projectile-motion-range-on-level-ground", "theta", R="10", v="10 m/s")["results"]
    for angle in ("rad", "deg"):
        assert all(calc_reads(x["calc"], float(x["si"]), si("deg"), {"angle": angle}) for x in theta)
    assert ev(theta[0]["calc"], "deg")["result"]["numeric"].startswith("39.357364802961")         # 39.36° in either mode
    assert ev(theta[0]["calc"], "rad")["result"]["numeric"].startswith("0.68691560072")
    assert r("work-energy-and-power-kinetic-energy", "E_k", m="1 kg", v="0")["results"][0]["calc"] == "0 J"
    assert not calc_reads("6 Ω", 6000.0, si("ohm"), {}) and not calc_reads("6 kΩ", 6000.0, si("A"), {})
    if full:  # every formula solves for every unknown and round-trips (slow: python physics.py --full)
        rnd = random.Random(1)
        fails, no_calc = [], []
        si_text = lambda f, n, x: f"{x!r} {si(f['spec'][n]['unit'] or ''):~C}"  # values are SI; say so
        for f in FORMULAS:
            if "refs" in f:
                continue
            first = f["names"][0] if f["names"][0] in f["spec"] else next(iter(f["spec"]))
            for _ in range(60):  # random inputs can be unphysical (m₀ < m_f in the rocket equation): draw again
                vals = {n: rnd.uniform(0.5, 2.5) for n in f["spec"]}
                try:
                    vals[first] = float(op_physics({"action": "solve", "expr": f["id"], "unknown": first,
                                                    "values": {n: si_text(f, n, x) for n, x in vals.items() if n != first}})["results"][0]["si"])
                    break
                except CalcError as e:
                    err = str(e)
            else:
                fails.append((f["id"], first, err))
                continue
            for n in f["spec"]:
                try:
                    res = op_physics({"action": "solve", "expr": f["id"], "unknown": n,
                                      "values": {k: si_text(f, k, x) for k, x in vals.items() if k != n}})
                    want = ureg().Quantity(vals[n], si(f["spec"][n]["unit"] or "")).to(f["spec"][n]["unit"] or "").magnitude
                    if not any(math.isclose(float(x["si"]), vals[n], rel_tol=1e-6) for x in res["results"]):
                        fails.append((f["id"], n, f"got {[x['text'] for x in res['results']]}, want {want}"))
                    no_calc += [(f["id"], n, x["text"]) for x in res["results"] if not x["calc"]]
                except CalcError as e:
                    fails.append((f["id"], n, str(e)))
        for x in fails:
            print("  round-trip:", *x)
        for x in no_calc:
            print("  no calc value:", *x)
        assert not fails, f"{len(fails)} round-trip failures"
        assert not no_calc, f"{len(no_calc)} answers without a calculator value"
    print("physics selftest ok")


if __name__ == "__main__":
    import sys
    selftest(full="--full" in sys.argv)
